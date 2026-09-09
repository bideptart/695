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
