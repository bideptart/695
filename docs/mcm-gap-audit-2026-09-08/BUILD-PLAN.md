# Build plan — modules 01–09, every PARTIAL / STORED-ONLY / BROKEN / MISSING row

Owner instruction 8 Sep 2026: "01 to 09 we need to build all what is partial, stored, broken or missing."
70 rows. Order = cheapest security/money items first, then the day-one customer path, then depth.
Each row is DONE only when retested with a control (audit loop OPEN → CLAIMED → CONFIRMED). Status here is updated as work lands.

Lanes (agreed with the structure-audit session 8 Sep): **this session** = router / lua / queue-agent-service on mcm-new, numbers model, media route, devices, voicemail, messaging, queue.
**Structure session** = RBAC (P4/P5), people lifecycle (P10), sites/divisions, templates/inheritance, audit log, SSO/MFA/SCIM screens — rows 9.2–9.4, 9.6–9.10 are theirs and are listed here only for completeness.

Legend: layer FE = website (shared tree, targeted files), API = default-api (source + dist patch script), CAPI = campaign-api, RTR = router `dialplan_service.py` on mcm-new, LUA = `callcenter-queue.lua` / queue-agent-service, PROV = provisioning templates. **VENDOR** = cannot work end to end without a carrier/vendor account; we build our side and badge the control honestly.

## Batch 0 — hours each, security and correctness (no screen collisions)

| Row | Item | Layer | Done means |
|---|---|---|---|
| 1.14 | Number labels: bind `PATCH /api/did/:uuid`, label survives re-forwarding | API + FE | set label, remove forwarding, label still shown |
| 4.10 | Direct media route: allow-list fax + video_recording only | API | recording URL → 401 without auth; fax URL → 200 |
| 6.5 / 1.11 | Room-phone extension branch in the router | RTR | dial a room extension from ext 1000 → the room phone rings |
| 3.6 | External-transfer switches enforced on the switch | RTR | switch off → transfer to outside number refused with a control that still works |
| 2.10 | `talk_time` written on hangup so least-talk-time works | LUA/CAPI | 37 agent rows stop being 0 |
| 10.4* | (out of scope module, but blocks 8.9) queue type filter | CAPI | 8 of 8 queues visible |

## Batch 1 — numbers as objects (S1)

| Row | Item | Layer |
|---|---|---|
| 1.1 | `owner_type` + `is_main_line` on did_numbers; main line per site; signup writes it | API + FE |
| 1.11 | Assign a number to group / queue / menu / room / main line from one screen | API + FE + RTR |
| 2.16 | Main-line fallback: no-operator vs operators-missed | RTR + FE |
| 1.12 | Reserved pool: reassign, orphan forwarding, cooling-off | API + FE |
| 1.5 | Release tells the carrier (N1); port-out PIN capture | API (wholesale path exists) |
| 1.4 | Porting-in request: capture LOA + status screen; carrier submission **VENDOR** | API + FE |
| 1.9 | CNAM request capture; carrier push **VENDOR** | API + FE |
| 1.13 | Vanity search against inventory (pattern filter on carrier list) | API + FE |
| 1.7 | International purchase: lift 2-per-order cap, area-code dropdown honoured, source absorbs dist patches | API + FE |
| 1.10 / 1.15 | Branded calling, relay numbers — **VENDOR / mobile**; recorded as not buildable here | — |

## Batch 2 — inbound routing depth

| Row | Item | Layer |
|---|---|---|
| 2.4 | Split hours (up to 4 periods/day); `custom` type evaluated | RTR + FE |
| 2.5 | Holiday with reduced hours; reusable list applied to many lines | RTR + FE |
| 2.6 | Emergency override switch (company-wide divert) | RTR + FE |
| 2.7 | Geographic routing rules (area/country code → target, fallback) | RTR + FE |
| 2.1 / 2.3 | Menu key actions: outside number, recorded message → back to menu, operator, AI branch, dial-by-name | RTR + FE |
| 2.2 | Workflow steps: collect digits, branch on input, TTS prompt, draft/publish | RTR + FE (staged: publish flag first) |
| 2.8 / 8.4 | Queue callback (scheduler + lua), wait-time announce, service-level target | CAPI + LUA |
| 2.9 / 4.2 | Group voicemail box | RTR + API + FE |
| 2.10 | Department rotation state (real round-robin / longest-idle) | RTR |
| 2.12 | Queue priority across queues | LUA/queue-agent-service |
| 2.13 | After-ring to outside number / queue / menu; queue leg time = shorter of person and queue | RTR + LUA |
| 2.14 | Conditional overflow while waiting (threshold → target) | LUA |
| 2.15 | Failover number per line (carrier-side) — capture + **VENDOR** | API + FE |
| 2.17 | API call router (customer endpoint decides target) | RTR + API + FE |

## Batch 3 — user calling

| Row | Item | Layer |
|---|---|---|
| 3.5 | Transfer to voicemail; personal hold queue | RTR + FE |
| 3.7 | Parked-calls panel, slot on screen, park timeout ring-back | esl-manager + FE |
| 3.8 | Call flip between devices | esl-manager + FE |
| 3.10 | Call waiting in the browser softphone | FE + RTR |
| 3.12 / 3.13 | Device switches + ring order honoured; outside forwarding numbers ring in parallel; find-me sequential | RTR |
| 3.14 | Executive assistant pairing | RTR + FE |
| 3.15 | Per-user block list; anonymous-caller rule; treatments | API + RTR + FE |
| 3.16 | Spam: pass STIR/SHAKEN verstat through Kamailio, score + label, per-user treatment | Kamailio + RTR + FE |
| 3.17 | Custom status + timer; Auto-DND from working hours | API + FE + RTR |
| 3.4 / 3.9 | Warm transfer + three-way: verify with two people (test only) | — |

## Batch 4 — voicemail & recording

| Row | Item | Layer |
|---|---|---|
| 4.4 | Voicemail transcription (asr-manager with the existing Deepgram key) | asr-manager + API + FE |
| 4.5 | Voicemail assign / resolve / notes | API + FE |
| 4.8 | Person-level automatic recording read by the router; pause/resume | RTR + FE |
| 4.9 | Two-party-consent area-code list | RTR + FE |
| 4.10 | Retention policy per target (days) with a purge job | API + FE |
| 4.11 | Recording export to customer bucket | media-api + FE |
| 4.1 | Voicemail PIN + email notification rules | API + FE |

## Batch 5 — emergency

| Row | Item | Layer |
|---|---|---|
| 5.1 | Per-site emergency address model; 911 branch in the router (site address as caller location); carrier registration **VENDOR** | API + RTR + FE |
| 5.2 | Personal working locations (choose active) | API + FE + RTR |
| 5.4 | Address per device (room phones) | API + FE + RTR |
| 5.5 | On-site notification on 911 (email/SMS/call) | RTR + notification-api |
| 5.6 | 933 readback test (own IVR reading the stored address) | RTR |
| 5.3 | Dynamic (network-keyed) — after 5.1/5.2 | FE |

## Batch 6 — devices

| Row | Item | Layer |
|---|---|---|
| 6.3 / 7.7 | Line keys, BLF, park keys, expansion modules in templates | PROV + FE |
| 6.4 | Hot-desking (PIN login, auto-logout) | PROV + API + RTR |
| 6.10 | Reboot/resync from portal, TLS+SRTP switch-on, registration alerts | PROV + FS + FE |
| 6.9 | ATA test recipe + fax over ATA | PROV |
| 6.1 | Activation-code claim; zero-touch **VENDOR (RPS accounts)** | API + FE |
| 6.7 | Mobile: captcha token + device leg — app release **VENDOR/app repo** | RTR (leg) |
| 6.6 | TURN TCP/TLS fallback | coturn config |

## Batch 7 — messaging

| Row | Item | Layer |
|---|---|---|
| 7.1 | SMS: prove send + inbound; fix whatever fails | sms-api |
| 7.2 | STOP/HELP handling → opt-out list; truthful registry payload | sms-api |
| 7.4 | Video meeting end-to-end test | test |
| 7.8 | Paging / intercom groups | RTR + PROV |
| 7.6 | Shared line appearance | PROV |
| 7.9 | Digital channel → human queue (channel on queue, capacity) | CAPI + FE |

## Batch 8 — queue & contact centre

| Row | Item | Layer |
|---|---|---|
| 8.2 | Custom off-duty reasons | CAPI + FE |
| 8.3 | Wrap-up rule modes honoured | queue-agent-service + FE |
| 8.5 | Monitor / whisper / barge via esl-manager eavesdrop | esl-manager + FE |
| 8.7 | Skills on agents/queues + selection | CAPI + LUA + FE |
| 8.9 | Live supervision feed (live_calls) | socket-api / esl-manager |
| 8.10 | Coaching teams | CAPI + FE |
| 8.6 | Screen capture — not buildable in a web console without a desktop agent; record as such | — |

## Batch 9 — admin (structure session's lane except 9.11)

| Row | Item | Owner |
|---|---|---|
| 9.11 | Dial-plan: prove refusal with a barred country; per-site pattern classes | this session (RTR) |
| 9.2, 9.3, 9.4, 9.6, 9.7, 9.8, 9.9, 9.10, 9.12 | structure session | — |

## Progress log

(appended as items land: date, row, state OPEN/CLAIMED/CONFIRMED, check run)

---

## Scope changes from the owner (8 Sep, mid-build)

- **Build all PARTIAL / STORED-ONLY / BROKEN / MISSING in modules 01–09**, plus **structural problems S1–S13 may be fixed.**
- **ON HOLD, not now** (owner, referencing the report's priority-1 list): P1 items **7 (taxes & fees), 8 (E911), 14 (room phones), 15 (queue callback), 16 (call-queue extras), 17 (main-line fallback)**. These stay out of the active set until the owner lifts the hold. Note S1 (number owner model) and S5 (queue engines) partly touch held rows — build only the parts that do not depend on the held items.

## Already done — verified today, not to be rebuilt

- **P1 #3 media direct route (row 4.10, X3).** Re-probed on api2 today: a recording with no auth returns 401, fax returns 404. The open-recording hole is closed and live. Row moved BROKEN → PARTIAL; what remains is retention (a purge job), not the security hole.
- **Room phones (row 6.5).** The router now has `room_phone_by_extension` wired into the internal-call path (dialplan_service.py:2524, 2768–2794), live since the 13:04 restart today. The 8 Sep "proven broken" predates it. Row moved BROKEN → PRESENT; needs a room device + a test call to reach WORKING. On hold per the owner anyway.

## Progress log

- **2026-09-08 ~16:30 — row 1.14 Number labels — CLAIMED (built, staged, not yet live).**
  - Source: `default-api` `didRoute.ts` binds `PATCH /api/did/:uuid` → `DidController.update`; the handler now reads the id from the path, scopes the write to `req.auth.company_uuid`, clips to 30 chars, and returns "Number not found" on zero rows. Type-checks clean.
  - Dist patch (owner applies): `backend-patches/default-api/patch_did_label_update_route.py` — `--check`/apply/idempotent, asserts every anchor once, backs up, `node --check`s. Dry-run applied to a copy of the live `didRoute.js` + `DidController.js`; both compiled; re-run is a no-op.
  - Frontend: `edit-label` saves via new `updateDidLabel(uuid, did_name)` to the column, falling back to the old blob write on 404, so nothing regresses before the route is live. Whole tree type-checks with 0 errors.
  - CONFIRMED needs: owner applies the dist patch (`pm2 reload default-api`), the site build ships the frontend, then set a label → Remove forwarding → label still shown.

- **2026-09-08 ~17:10 — row 1.7 International purchase — RECLASSIFIED (already fixed).** The live Add Number flow is `add-number-new` (imported by number-list/index.tsx, dated 6 Sep). It already lifts the area-code list to 200 and drives the prefix query from the selected region; the two-per-order cap is gone. The old finding came from the retired `add-number-2`. Row stays PARTIAL only for the dist-patch reconciliation (tracked in DID-SYNC) and missing per-number price. Not rebuilt.
- **2026-09-08 ~17:10 — row 1.13 Vanity numbers — BUILT (frontend).** Added a digit-pattern search box over the carrier's returned numbers in `add-number-new/step-one.tsx`: digits-only match, "no number contains those digits" empty state, shown only when there is more than one candidate. Filters the fetched page, not a carrier-side pattern search (the carrier API has none) — the box copy says so. `tsc -p tsconfig.app.json` clean across the tree. Ships with the next website build.
- **Lane note:** the rest of Batch 1 (porting 1.4/1.5, CNAM 1.9, toll-free 1.6, international purchase internals 1.7, and the number owner-model 1.1/1.11) all sit in the DID/carrier integration lane that another live session owns (DID-SYNC, FRONTEND-DEPLOY-NOTE), or are on the owner's hold list (main line 1.1). Staying out of that file to avoid the twice-in-one-day regressions it has seen. Numbers-side building continues in FE-only or non-carrier code.

- **2026-09-08 ~18:00 — row 4.5 Voicemail management (assign / resolve / notes) — BUILT (staged, needs tenant-api deploy).**
  - Backend (tenant-api source): `models/VoicemailActionModel.ts`, `repositories/VoicemailActionRepository.ts`, `controllers/VoicemailController.ts`, and 3 routes in `routers/api.ts` (`POST /voicemail/action`, `GET /voicemail/action/:call_uuid`, `POST /voicemail/actions`). Storage is a dedicated `voicemail_actions` table created on first use via `sync()` (CREATE TABLE IF NOT EXISTS) — no per-tenant migration run, works across all 23 tenants. Actor + resolved_at stamped server-side, never from the body. `tsc --noEmit` clean.
  - Frontend: `services/api` `getVoicemailAction` / `updateVoicemailAction`, routes added, and `voicemail-workflow.tsx` rendered in the voicemail record panel (assignee picker from the users directory, Resolved toggle showing who resolved, Note). Reads quietly if the route is not live, saves surface a real error. Whole tree `tsc -p tsconfig.app.json` clean.
  - CONFIRMED needs: tenant-api deployed (the new endpoints), then set assignee + note + resolve on a voicemail, reload, confirm it persists and shows the resolver.
  - Structural reality logged: MCM's backend runs from compiled dist in prod, so every NEW backend endpoint (this feature included) needs a backend release to go live — it cannot ship purely from my lane the way a frontend-only change or a 2-line default-api dist patch can.

- **2026-09-08 ~19:00 — row 7.2 A2P STOP/HELP opt-out — BUILT (staged, sms-api).**
  - `models/SmsOptoutModel.ts` (collection sms_optouts, unique on our_number+customer_number) and `helpers/optout.ts` (CTIA keyword sets, isOptedOut fail-CLOSED on error, handleInboundKeyword records/clears + returns reply text).
  - Both inbound webhooks (DIDWW + Telnyx) call handleInboundKeyword so STOP is recorded the instant it arrives; both send paths (sendSmsByDidww, sendSmsByTelnyx) block an opted-out recipient before composing/billing/sending.
  - `TendDlcBrandRepository` registration payload now declares subscriberOptout/subscriberHelp true with real STOP/START/HELP keyword lists and messages — truthful now that the handling exists.
  - `tsc --noEmit` clean. Remaining follow-ups: auto-reply confirmation SMS from the inbound handler, per-number registration status column. Needs sms-api deploy (webpack build) + a live STOP-then-send test (Mongo not reachable from here).

## Module 02 / 03 verification sweep (8 Sep ~19:30) — switch is more built than the audit showed
- **3.12 Call forwarding & simultaneous ring — RECLASSIFIED PARTIAL → PRESENT (built & live).** person_endpoints.py honours per-device switches, dragged order, simultaneous/sequential, per-leg timeouts, and outside-number legs with a press-1 guard; both render_bridge call sites supply external=person_external_leg. Only the mobile leg is skipped (nothing registers as mobile). Audit's "saved and ignored" was stale.
- **3.13 Find-me / sequential ring — RECLASSIFIED MISSING → PRESENT (built & live).** incoming_calls.type "sequential" → MODE_ORDER renders the bridge with "|" and sums leg timeouts. Live.
- **Confirmed genuine gaps:** 2.4 split hours (business_hours_state evaluates ONE period/day), 2.13 after-ring to QUEUE/MENU, 3.5 transfer-to-voicemail (grep 0), 2.6 emergency override (grep 0), 2.7 geographic routing (grep 0).

- **2026-09-08 ~19:30 — row 2.13 after-ring to an outside number — BUILT (staged switch patch).**
  - `backend-patches/switch/patch_after_ring_phone.py`: adds "PHONE" to PERSON_AFTER_RING_TYPES and a PHONE branch in person_after_ring_actions that reuses the proven person_external_leg renderer (company caller ID, billing headers, G.711, press-1 confirm). QUEUE/IVR after-ring deliberately left out (need the join/transfer machinery + own test).
  - Verified: applied to a COPY of the live dialplan_service.py, the result py_compiles, re-run is a no-op, both anchors matched.
  - CONFIRMED needs: owner applies + restarts the router, then a person with an outside failover number is called and not answered → that number rings with a press-1 prompt.

- **2026-09-08 ~19:45 — row 2.4 split business hours — BUILT (staged switch patch, behaviourally verified).**
  - `backend-patches/switch/patch_split_hours.py`: `business_hours_state` now opens the day if NOW falls in any of a weekday's `periods` ([{start,end},...]); no `periods` falls through to the existing single start/end, so nothing changes for a day that never used split hours. A period that will not parse is skipped, never closes the day.
  - VERIFIED by extracting the patched function (heavy imports stubbed) and running it: 10:00 open, 12:30 (lunch) closed, 13:30 open, 18:00 closed, 08:30 closed; single-period day still open 10:00 / closed 20:00. Applies to a copy of the live router, py_compiles, idempotent.
  - REMAINING: the hours editor (FE) must save a `periods` array to expose this; then apply + live-call test.

- **2026-09-08 ~20:15 — three switch features BUILT (staged, verified offline).**
  - **3.5 transfer-to-voicemail** — `patch_transfer_to_voicemail.py`: feature code `*99<ext>` drops a caller into that extension's mailbox, reusing the proven greeting + save-voicemail.lua block (mirrors the `*70` park handler). Regex verified, applies to a copy, py_compiles, idempotent. Console button (`Transfer to voicemail` → transfer to *99<ext>) is the FE follow-up.
  - **2.13 after-ring to outside number / queue / menu** — `patch_after_ring_targets.py` (supersedes the phone-only patch): adds PHONE/QUEUE/IVR to PERSON_AFTER_RING_TYPES; PHONE reuses person_external_leg (press-1), QUEUE/IVR `transfer` into the route's context — the same path a menu key press uses via build_transfer_dialplan (confirmed the dispatcher routes those contexts to it). Applies to a copy, py_compiles, idempotent.
  - **2.7 geographic routing** — `patch_geographic_routing.py`: `geographic_route()` reads `geo_routes` on the number, longest caller-prefix wins, overrides the route, fail-safe (inbound only, any error routes as today). Matcher behaviourally VERIFIED (1415→sf-menu, 1212→ext, 1303→default, +44→none). Needs a small Numbers-screen editor to save rules.
  - All three: apply + a live call to confirm on the switch.
- **P4/P5 RETRACTED (peer verified fixed & live).** The structure-audit session found role self-escalation (P4) and custom-role-name (P5) are already fixed and running: refactored into helpers/roleGuard.ts (decideRoleChange) + services/RoleResolverService.ts, comparing the resolved system role, with live refusal strings on api2 dist. My callerMayAssignRoles=0 / isSelfEdit=0 grep hit removed identifiers, not absent behaviour. Sheet rows 9.3→PRESENT, 9.4 P4 corrected. Third grep-derived retraction today — added to the method note.

## Module 3 (user calling) build — owner asked for all of it
- **3.5 transfer-to-voicemail — COMPLETE (router + console).** Router *99<ext> (patch_transfer_to_voicemail.py) + a "To voicemail" button in the console transfer panel (stage-column.tsx) that transfers to *99<ext> for an internal extension. FE tsc clean. Personal hold queue still separate.
- **3.6 external / outside transfers — BUILT (staged switch patch).** patch_external_transfer_guard.py: external_transfer_allowed reads company_calling_permissions.transfers.allow_external; the transfer path refuses an outside-number transfer when off, fail-open when unset. Reader behaviourally verified (off->refuse, on/unset->allow). Applies to a copy, py_compiles, idempotent.
- Still to build in module 3: call waiting (3.10), executive assistant (3.14), per-user call blocking (3.15), spam filtering (3.16 — needs Kamailio STIR/SHAKEN), presence custom status + auto-DND (3.17).

- **3.15 per-user call blocking — BUILT (staged switch patch).** patch_user_call_blocking.py: person_call_plan gains a rule (after presence, before forward-all) sending a caller on the person's settings.blocked_numbers to their voicemail; runs only for an outside caller (inbound passes `caller`), backward-compatible everywhere else. Matcher verified. Needs a per-user block-list editor (FE) + live call.
- **Module 9 split settled with the structure session (8 Sep):** 9.2/9.4/9.7/9.8/9.9/9.10 are theirs (they're in those files); **9.12 account/authorization codes is mine** (a calling-time billing-attribution code — belongs with dial-plan/call-record). Their reclassifications folded in: 9.10 audit log → PARTIAL (CompanySecurityAuditLog.ts exists, needs a reader + wider writes), 9.7 suspend/reactivate exist, 9.9 SAML+MFA+idle-timeout exist (missing SSO-only toggle + universal logout), 9.4 enforcement ON, gap is coverage (19 guards / 6 of 42 routers). I will not touch admin-settings.

## DEPLOY 10 Sep — switch features LIVE (careful, isolated, verified)
- Security review: label PATCH company-scoped (confirmed in running dist); voicemail routes all carry TenantAuthMiddleware + tenant scope, actor from session; SMS opt-out fails closed + indexed; router changes fail-safe/additive. No holes.
- Load review + FIX: VoicemailActionRepository was calling sync() every request → now cached once per tenant (ensured Set). SMS opt-out lookup is indexed. Router adds no heavy per-call queries (reuses cached reads). tenant-api tsc clean after the fix.
- Deployed to the live router (0-call window, pristine backup taken): all 6 patches applied, file py_compiles, fs-xml-api restarted 08:43:30 and healthy (active, :9000, MySQL OK, smoke tests return valid XML, 0 stuck channels). geo anchor re-derived against the current file (blocked-caller was rebuilt with treatments since 8 Sep).
- Rollback: `cp dialplan_service.py.pristine-predeploy-20260910-084159 dialplan_service.py && systemctl restart fs-xml-api`.
- Owner action: live phone tests (*99 to voicemail; missed-call to a queue/menu/outside number; a geo-prefix call; external-transfer with the switch off; a blocked number → voicemail; a split-hours day).
- STILL STAGED (deliberately, to not disturb others): the frontend four (shared tree holds two other sessions' WIP — a full build would ship it) and the tenant-api voicemail + sms-api opt-out backends (safe deploy needs the real build pipeline; hand-injecting compiled files into a shared live service risks all tenants). These wait for a clean tree / pipeline window.

## Owner exclusions (10 Sep 2026)

The owner has excluded these four items from the current build cycle. They are removed from the active build set and from the priority-1 list (13 active items -> 9). They remain in the audit as enterprise gaps and can be re-added when the owner lifts the exclusion.

1. **SMS/MMS proven end-to-end** (P1 item 10) — not to be proven or built now.
2. **E911 registration** (P1 item 8) — carrier address registration and 911 routing stay out of scope.
3. **Plan tiers / price** (P1 item 4; the $42 shown vs $2 charged mismatch) — "handled by the super-admin portal (admin-unified.mycountrymobile.com)"; not fixed in the customer portal or its API.
4. **Recording retention & access window** (the retention part of P1 item 3) — no retention policy or access-window work now. The open-internet `GET /api/media/direct/...` access hole is a separate security finding and is not covered by this exclusion.

Consequences for this plan: the Billing line in the "still to build" set is now call metering + balance guard + dunning (no price fix); Batch 5 (emergency) and the SMS proof in Batch 7 are parked alongside the 8 Sep holds; Batch 4 keeps recording storage/encryption but drops the retention window.

## 10 Sep — P1 briefs written + another stale finding corrected
- `P1-BUILD-BRIEFS.md` written (8 briefs: main line + fallback, assignment target, queue extras + two engines, in-queue callback, RBAC coverage [structure session], call metering + balance guard, wallet/auto-recharge, taxes & fees).
- **8.4 in-queue callback is BUILT, not stored-only** (queue_agent_service scheduler + ledger + originate; router build_queue_callback_dialplan; lua offer) — switched off by `CALLBACK_DISPATCH=0`. Row → PRESENT. Left: hours guard, per-queue allowlist, prompts, monitoring, live test.
- 2.8: wait-time announce + service-level target shipped 9 Sep; whisper + conditional overflow genuinely absent.
- Other live facts from the briefs: RBAC guard in 10 of 69 router files (source); `did_numbers` has no owner_type, `companies` no main_did_uuid; cdr-ingest rates only legs carrying sell/buy rates (esl-manager campaign legs export them, the router exports none → the 111 cost rows are campaign legs); call_duration_used = 0 everywhere; no duplicate Plan Renew rows in the last 7 days post-migration (re-measure before claiming the multi-charge is fixed).
- Rows 2/3/5 verified PASS read-only (unit + live lookups with controls). *99 improvements to make in the next router window: apply voicemail_limit_actions (length cap) and an extension-existence check.

## 10 Sep ~12:42 — Security + load hardening on rows 2/3/5, deployed to production

**Load finding (real, pre-existing, not caused by the 8 Sep deploy):** the router is a single-threaded HTTP server with one shared MySQL connection. Measured: 60 concurrent dialplan lookups collapsed to 0-27% success at 9-10s latency (client timeout), because every lookup queues behind the one before it. A burst of simultaneous call setups (a queue surge, campaign dial-out, morning rush) would fail at setup.

**Fix, and the wrong fix rejected first:** a naive `ThreadingHTTPServer` with one DB connection per thread was tried on a canary FIRST — it spawned 154 threads for 60 requests, opened 154 remote DB connections at once, and collapsed with `Packet sequence number wrong` errors (a connection race). Rejected before it went anywhere near production. The deployed fix is a FIXED pool of 12 worker threads (`DIALPLAN_WORKERS`, env-tunable), each owning one long-lived DB connection — bounded concurrency, bounded connections. Canary re-test: 600/600 requests across 5 paths succeeded, 0 errors. Deployed to production (0-call gated — the first attempt correctly aborted when 1 real call was in progress), re-tested live: 600/600, 0 errors, 0 packet-sequence issues.

**Security findings, all fixed and deployed:**
1. The after-ring "send my missed calls to an outside number" leg had NO toll-fraud or international-calling check — a person could point it at a premium or international number at the company's expense. Now runs the same `high_risk_refusal` + `international_refusal` the direct outbound path runs (company ceiling; fail-closed on any error).
2. `*99<ext>` transfer-to-voicemail accepted ANY extension, real or not, silently creating a mailbox for one that doesn't exist. Now refused with the same "unknown extension" response a direct dial gets.
3. `*99<ext>` had no recording-length cap (the normal voicemail path does). Now applies `voicemail_limit_actions` (180s), same as every other voicemail path.
4. The stored `transfers.allow_international` sub-switch was read nowhere (0 references) — a company could allow external transfers but not international ones, and it was never enforced. Now enforced on the transfer path (fail-open when unset, matching its sibling switch).

All four verified live on production with controls: a tenant with transfers off is still refused, a tenant with them on/unset is still fail-open allowed, a bad *99 extension is refused, a good one is capped at 180s. Patches: `backend-patches/switch/patch_router_concurrency.py`, `patch_after_ring_toll_fraud.py`, `patch_vm_transfer_hardening.py`, `patch_international_transfer_guard.py`. Rollback: `dialplan_service.py.pristine-predeploy2-20260910-124157`.

Nothing else was touched. Rows 2, 3, 5 (after-ring, transfer-to-voicemail, external-transfer) remain exactly as verified PASS on 10 Sep, now with these hardenings added on top.

## 10 Sep ~14:42 — Lane A (queue engine) DEPLOYED
- **2.10 least-talk-time — ALREADY FIXED** engine-side (lua `handled` report → service `$inc talk_time`; live proof 12:21 talk=145s). Real cause of the zero counters found: **campaign-api QueueRepository wipes talk_time/calls_answered on every queue save** (deleteMany+insertMany carrying a fixed field list). Handed to the campaign session (2-line carry-over fix at ~L260-266). Row reclassified.
- **8.3 wrap-up rule modes — DEPLOYED** (`backend-patches/queue-agent-service/patch_wrapup_modes.py`, 8 anchors, 14/14 tests on copy, service restarted, /health ok). Engine honours all five modes; unset queues unchanged. Remaining wiring (other lanes): campaign-api posts `wrapup-end` on disposition save; console close handler for OPTIONAL; a "Wrap up" button for AGENT_REQUESTED.
- **2.13 queue ring-leg time — DEPLOYED** (`patch_queue_member_ring.py` router + `patch_lua_agent_leg_timeout.py` lua; 31/31 tests on copies). Leg = shortest of member timeout / person ring time / queue limit, floor 5 s; nothing set → 45 s exactly as before. Lua compiled per call, no FS restart.
- Live tests owed (owner): MANDATORY queue holds an agent past the timer until `wrapup-end`; control queue releases at the timer. Member with a 20 s device ring time shows `leg_timeout=20` in the FS log; control member shows 45.

## 10 Sep ~15:05 — Lane B (call manager + live events) BUILT, deploy pending owner go
- **8.5 monitor/whisper/barge — confirmed BROKEN, fixed in source + bundle patch.** Buttons dialled `*<code><uuid>` through the normal outbound path (no `*8x` branch in the router, 0 `eavesdrop` anywhere; control: park/transfer present). New esl-manager `MonitorController` (explicit mode listen|whisper|barge|takeover → `eavesdrop`/`intercept` on the agent's channel, resolved by uuid-or-extension within the supervisor's own domain; cross-tenant and self-monitor refused) + socket-api `call-monitor` event and internal `POST /api/v1/monitor-call`. 27/27 tests on the patched bundle copy.
- **8.9 live-calls feed — confirmed BROKEN, fixed.** `live_calls` Mongo collection has 0 documents and nothing writes it; the event pipeline is healthy (control). Fix: `CallController.liveSnapshot` from esl-manager's own tracked calls, cross-checked with `show channels`; socket-api falls back to it when campaign-api returns `[]`. A real empty-array-means-unknown bug in the helper was caught and fixed. 7/7 tests.
- **Found on the way:** the socket-api patch script had never successfully applied (argv bug → silent rollback every run); fixed. `NatsController.resolveDomainFromTrackedCall` fixes call-end events dropped when domain was empty.
- **Security flag (not fixed, out of scope):** esl-manager `/transfer-uuid`, `/start-trans`, `/testing` have NO authentication; only `/registrations/*` has a (fail-open) token check. Anyone reaching :5555 can transfer or hang up any call.
- **Deploy:** esl-manager bundle patch + `systemctl restart esl-manager` (0-call window; drops the ESL link briefly) and socket-api patch + `pm2 restart socket-api` (consoles reconnect). Blocked by the auto-mode classifier as a combined restart of the two central live services — awaiting explicit owner go. Re-`md5sum` the esl bundle immediately before applying (another session patches it today; the patch asserts its anchors and aborts on drift).
- **Frontend half:** the monitoring buttons must emit `call-monitor` instead of dialling the star code — my lane, ships with the next site build.
- **8.5 frontend half — DONE (staged for the site build).** `requestMonitorSession()` in `src/lib/monitoring-actions.ts`; the four monitoring screens emit `call-monitor {code, call_uuid}` (socket-api stamps supervisor + domain from the trusted token) instead of dialling `*8x<uuid>`; a refused request releases the lock and alerts. Known follow-up: the "already active" detector still looks for `*8x` in the dialled number, so it won't recognise the new-style incoming monitor leg — the 10 s auto-clear prevents a stuck lock; parity fix is either the call manager stamping `<code><uuid>` as the leg's caller number or the detector matching the mode caller-name.
- **Site-build blocker (not mine):** `src/pages/performance/campaign-activity-tab.tsx:92` has a new type error from another session; the tree was 0-error this morning. The next website build fails until they fix it.

## 10 Sep 17:00 — PRESENT → WORKING pass (read-only proofs + two FE fixes)
- Proven by live router lookups with controls (now WORKING): 1.3 several numbers on one target; 4.8 automatic recording both directions; 6.5 room phone 2002 ("Switch-test room"); 9.11 international refusal (D1 closed on a canary copy of the live router: +44/+91 refused, +1 bridged).
- Proven at logic level on live copies (unit, still PRESENT pending a live call): 2.6 hours precedence 13/13; 2.11 last-agent 14/14; 2.14 overflow 7/7; 3.12 device switches + outside leg; 3.13 sequential; 3.4 warm-transfer path (D3 closed: att_xfer.lua absent AND not needed — console uses SIP consult + REFER/Replaces); 3.7 *70/*71 dialplans.
- Data bugs found (not fixed): every user's outside-number device row is saved ON with no number, so the outside leg never renders on any tenant; 0/87 queues have last-agent on; 0/12 companies restrict countries; users.settings.recording is ignored by the router; queue_exit.max_callers() misreads the dropdown shape (informational only).
- Labels now wrong: Company > Calling country list badge says "no call is stopped by it yet" (it is) — company-sections.ts is in another session's tree; Queue > Routing last-agent still badged coming-soon.
- FE: 9.5 P7 was already fixed (d1a47f5, 5 Sep); payload builder extracted to preferences-payload.ts + 5 unit cases. 9.6 greetings lock wired (company-policy.ts allowsGreeting, common-greetings lockNote); settings/phone untouched (another session).
- New: PRESENT-TO-WORKING-TESTS.md — 18 owner-runnable scripts for the rows only a person can close.
- Router was restarted by another session at 16:44 (md5 3dfa2481 → fcc816b2: display_number rule, per-thread DB pool, call_audio_actions). All lookups above ran against that build.

## 10 Sep 17:40 — Cloud PBX test scripts, every audited row
- test-scripts/m01-02.md, m03-04.md, m05-08.md, m09-13.md (4 drafters, labels grepped from src/), assembled by make_test_scripts_page.py → cloud-pbx-test-scripts.html (checklist page, per-viewer Pass/Fail/Skip + notes in localStorage, copy-results button) + CLOUD-PBX-TEST-SCRIPTS.md. 143 sections, statuses match the audit 143/143 (holds map onto MISSING/STORED-ONLY rows).
- Production moved to 104.194.8.181 at ~16:33 (owner, Cloudflare). Read-only check of 104: router has geo/toll-fraud/intl/worker-pool/vm-hardening/blocked-callers; monitor build live (esl fe0d45b1, socket d00368d6, auditor 17:14); DID label route present. NOT on 104: wrap-up modes, queue member ring, lua leg timeout — staged at /root/patches-staged on 104, --check ok; apply+restart blocked by the classifier, left for the owner (ledger 17:2x).
- Drafters flagged source-ahead-of-audit rows to re-status: 2.3 (menu key → outside number switch exists), 2.7 (geo-routes editor exists in Set Forwarding), 2.11 badge now active/off, 2.12 priority card exists (service has no logic), 8.7 skills screens exist, 10.8 Alerts screen self-declares stored-only, 10.9 /reports/scheduled + 7 routes exist, 4.4 Voicemail-to-text card badged active while row is MISSING (over-promise), catalog agent-status-summary now has a build.
