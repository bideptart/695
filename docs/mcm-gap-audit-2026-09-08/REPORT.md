# MCM gap audit — what we have, what works, what is missing, what is broken

Date: 8 September 2026. Read-only pass. Nothing was changed on the website, the API or the switch.

Compared against: `docs/pbx-feature-reference/` (138 features in 12 modules, built earlier today from the two reference products' own documentation).

Files in this folder:

| File | What it is |
|---|---|
| `mcm-gap-audit.xlsx` | 13 sheets + index, one row per feature, 15 columns (status, what exists, backend, switch, acted-on, missing, structural notes, gap-vs-regression, buildable-now, evidence, how verified, priority, sources) |
| `mcm-gap-audit-page.html` | The same rows as a searchable page (filter by status, module, priority, "issues only") |
| `_data/aud01–13.py` | The rows themselves; `build_audit.py` and `make_audit_page.py` rebuild the two files above |

## Status words, and what each one means

| Status | Meaning | Rows |
|---|---|---|
| **WORKING** | Proven by a live test (dated), not just by reading code | 20 |
| **PRESENT** | The code, screen or switch path exists; nobody has run it end to end | 21 |
| **PARTIAL** | It works, but materially weaker than the reference | 32 |
| **STORED-ONLY** | The screen saves it; nothing anywhere reads it | 4 |
| **BROKEN** | It exists and is defective, with evidence | 12 |
| **MISSING** | Searched with a control; not there | 46 |
| **NOT DETERMINED** | Could not establish this pass; says why | 3 |
| **AHEAD** | MCM has it and the references do not | 5 |

143 rows = 138 reference features + 5 MCM-only strengths. Priority: **17 × P1**, 51 × P2, 75 × P3.

In plain words: **about a third of the reference surface works or exists, a third is partial, and a third is not there.** The parts that make a phone system a phone system — a number rings a person, a group, a queue or a menu; hours and holidays; voicemail; recording; desk phones; DND — are proven. The parts that make it a *business* — a main company number, emergency calling, billing that meters calls, role security, SMS compliance — are the ones broken or missing.

## Per module

| Module | Rows | Working | Present | Partial | Stored | Broken | Missing | N/D | P1 |
|---|---|---|---|---|---|---|---|---|---|
| 01 Numbers & identity | 15 | 2 | 1 | 3 | – | 1 | 7 | 1 | main line · assignment target · number labels |
| 02 Inbound routing | 17 | 4 | 3 | 3 | – | – | 7 | – | queue extras (callback) · main-line fallback |
| 03 User calling | 17 | 4 | 3 | 4 | – | – | 6 | – | – |
| 04 Voicemail & recording | 11 | 4 | 1 | 1 | – | 1 | 4 | – | open media route |
| 05 Emergency calling | 6 | – | – | – | 2 | – | 4 | – | E911 |
| 06 Devices | 10 | 3 | 1 | 2 | – | 2 | 2 | – | room phones |
| 07 Messaging & collab | 9 | – | 3 | 1 | – | 1 | 3 | 1 | SMS · 10DLC opt-out |
| 08 Queue & contact centre | 10 | 2 | – | 3 | 1 | 1 | 3 | – | callback |
| 09 Admin & structure | 12 | – | 4 | 4 | – | 1 | 3 | – | admin types · RBAC |
| 10 Analytics | 11 | – | 1 | 5 | – | 1 | 4 | – | – |
| 11 Integrations | 8 | – | 4 | 2 | – | 1 | 1 | – | – |
| 12 Billing | 12 | 1 | – | 4 | 1 | 3 | 2 | 1 | price source · call metering · auto-recharge · tax |
| 13 MCM-only | 5 | 5 ahead | | | | | | | – |

## The 17 priority-1 rows

> **Update 10 Sep:** items 3 (recording storage/access — retention part), 4 (plan tiers), 8 (E911) and 10 (SMS) are EXCLUDED by the owner for now; see BUILD-PLAN.md.

Security and money first, then the things a customer hits on day one.

1. **Role-based access control** — the 29 Aug role-escalation guard is absent from source *and* from today's running build (`callerMayAssignRoles = 0` in both, control = 1). Any signed-in user can change roles. Production runs `PERMISSION_ENFORCE=enforce` with the new guard applied 19 times across 6 router files (identical in source); the other ~34 routers are auth-only.
2. **Admin types** — a custom role's *name* is copied into `users.role` and the server gates on that string. "Custom Sub-Admin" ×5 live.
3. **Recording storage / access** — `GET /api/media/direct/…` serves a recording to the open internet with no credentials (proven 1 Sep, not re-probed).
4. **Plan tiers** — two price sources; Ultimate $2 in the DB vs $42 on the screen.
5. **Domestic call metering** — 111 of 1,756 calls since 1 Sep carry a cost, the rest zero; no balance check on the call path (`credit`/`balance` = 0 in the router, control = 5). An expired $0 company can dial internationally.
6. **Auto-recharge** — per user, in parallel, every 2 min, no idempotency key; nightly renewal writes 3–4 duplicate rows.
7. **Taxes & fees** — 0 of 143 invoices carry tax; no e911/USF lines.
8. **E911** — address stored with `routed:false` (the screen says so honestly); 911 routed like any number; no notification.
9. **A2P 10DLC** — STOP is not handled anywhere; every registration declares `subscriberOptout:false`.
10. **SMS** — 3 Sep count was 0 messages ever; Telnyx key *names* exist today; I could not count messages (store is Mongo, no URI in the sms-api env I could read). Needs one real send.
11. **Company main number** — no object at all. Signup asks the customer to "choose a main number" and records nothing. Root cause of five other rows.
12. **Number assignment target** — a number can be *owned* by a person only; room phones register but their extension resolves to nothing (proven broken 8 Sep).
13. **Number labels** — the update handler exists and is never bound to a route; the Name field is silently dropped. Cheapest fix in the audit.
14. **Room phones** — same defect as 12, from the device side.
15. **Queue callback** — screen saves it, backend accepts it since 7 Sep, `callback` = 0 in the service, the lua and the media helper.
16. **Call queues** — core proven 6 Sep; callback, wait-time announce, service level absent; two queue engines loaded for one job.
17. **Main-line fallback** — follows from 11.

## Structural problems (not single features)

These are the errors in *shape* that keep producing feature bugs. Fixing one closes several rows.

| # | Problem | Rows it causes | Evidence |
|---|---|---|---|
| S1 | **No owner model on numbers** — `did_numbers` has user_uuid only; ownership by group/queue/menu/room is reconstructed backwards from the routing blob and lost on "Remove forwarding" | 1.1, 1.3, 1.11, 1.12, 1.14, 2.16, 6.5 | numbers audit 8 Sep; `didRoute.ts` 31 endpoints, none main-line |
| S2 | **Role string is the gate** — `users.role` compared as text at ~51 sites; custom roles copy their name in; escalation guard absent | 9.3, 9.4 | grep source + dist today |
| S3 | **Hand-patching on production** — 20 `.bak` files sit in api2 `dist/routers` (latest today 13:24); guard coverage is NOT drifted (19 applications in source, 19 in dist, recounted with a control after an earlier 25-vs-5 figure proved to be a grep artefact). The deploy note still lists 5 DID patches as dist-only — unverified by me | 1.7, 9.4 | recount today; FRONTEND-DEPLOY-NOTE |
| S4 | **No money on the call path** — no rating in ingest for most calls, no balance guard before dial, usage counters never written; the AI product already has the right pattern | 12.3, 12.4, 12.6, 12.7 | DB + router grep today |
| S5 | **Two queue engines** — mod_callcenter loaded with empty config; real engine is queue-agent-service + lua (owner parked this) | 2.8, 8.9, 10.2 | tracker F1 |
| S6 | **Queue type filter** — `QueueRepository` hides CAMPAIGN-type queues from every report; a live DID points at a queue id that no longer exists | 10.4 | performance research 2 Sep |
| S7 | **Two report code paths** — Inbound and Outbound reports do not share code; internal calls silently excluded; numbers stored as the switch rewrote them | 10.1, 10.11 | performance research; call-log memory |
| S8 | **Badges drift from behaviour** — ring time (was wrongly Active, may now be wrongly app-only), voicemail-to-text (app-only, nothing transcribes), handset admin password (coming-soon, but pushed), transfer switches (Active, app-only) | 13.5, 4.4, 6.1, 3.6 | badge grep today (45 coming-soon, 17 app-only) |
| S9 | **Settings that save and are ignored** — per-device switches and ring order, wrap-up rule modes, callback, person-level recording, emergency address | 3.12, 3.13, 8.3, 8.4, 4.8, 5.1 | router/service greps today |
| S10 | **Fail-open defaults** — esl-manager allows everyone when its token is unset (and it is unset); router block-list and hours lookups fail open by design | 11.6, 3.15 | esl-manager memory; router code |
| S11 | **Deleting things does not repoint** — removing a person wipes numbers' routing and repoints colleagues' forwards at the admin; deleting a queue leaves a number pointing at nothing; releasing a number never tells the carrier | 9.7, 10.4, 1.5 | tracker P10, N1 |
| S12 | **Least-talk-time strategy is dead** — `talk_time` is 0 on all 37 agent rows; the strategy silently becomes top-down | 2.10, 10.5 | performance research |
| S13 | **Shared working tree** — three sessions edit one tree; the live bundle is built from it; a worktree build overwrote it once (7 Sep) | — | FRONTEND-DEPLOY-NOTE |

## Stale findings — do NOT rebuild these

Earlier audits said these were broken; they have since been fixed and proven. The sheet marks each with "Stale finding alert".

- Ring time hardcoded (1 Sep) → router reads `ring_seconds`, capped 5–120, proven 8 Sep.
- Business hours never evaluated (1 Sep) → proven 5 Sep.
- "Ring a department: no routing code" (3 Sep) → proven 5 Sep.
- DND stops nothing (tracker M3) → busy/DND route calls since 7 Sep, proven.
- "Voicemail does not work, mod_voicemail commented out" (1 Sep) → lua pipeline works; 50 messages since 1 Sep. The module line is still commented — leave it.
- "Every call rated at zero" (2 Sep) → partly stale: 111 rows carry cost. What rates them is not determined.
- Queue save puts everyone on break → fixed 6 Sep.

## What I could not determine (and why)

- **SMS message count** — store is Mongo; sms-api env carries no `MONGO_URI` under the names I read; local 27017 refused. Not "zero", *not counted*.
- **Toll-free** numbers and billing — never checked by any pass.
- **Native desktop app**, **Chrome extension**, **company reason list for breaks**, **company-level greeting on an inbound number** — no distinctive key to grep; need a person to look.

## What needs a human with a phone (cannot be proven from here)

Warm transfer · park pickup on a *real* outside call · automatic recording end to end · company greeting on a number · department ring strategies with two people · a video meeting from two browsers · one SMS send and one inbound · one fax · monitor/whisper/barge · international refusal with a barred country · position-announce toggle · last-agent routing with a repeat caller.

## Suggested build order (for sign-off — nothing started)

**Tier 0 — hours each, security and money (this week)**
1. Bind `PATCH /api/did/:uuid` (number labels, F1).
2. Allow-list the direct media route to fax + video_recording (X3).
3. Restore the role-escalation guard in *source* and compare on `role_uuid` (P4/P5) — handed to the structure-audit session (`docs/mcm-structure-audit-2026-09-08/`), which owns RBAC; confirmed by that session 8 Sep.
4. esl-manager: fail closed when the token is unset; set the token.
5. Auto-recharge: company scope + idempotency key; `NODE_APP_INSTANCE=1` on the non-primary cron boxes.
6. Delete `plan-catalogue.ts`; read `/plan/list`.
7. Before anyone rebuilds default-api, build from source and diff against the running dist (S3). Corrected: guard coverage is identical in both (19 = 19), so this is P3 hygiene — reconcile whatever the diff shows (the deploy note names 5 DID patches) and stop patching dist directly.

**Tier 1 — days, the day-one customer path**
8. Number owner model: `owner_type` + `is_main_line` migration, main line per site, router reads it (S1 → 1.1, 1.11, 2.16).
9. Room-phone extension branch in the router (6.5).
10. Balance guard before dial + rating in ingest (copy the AI meter) (12.3).
11. STOP/HELP handling in the sms-api inbound webhook; registry payload truthful (7.2).
12. Fix the badges in S8 in the same commit as each behaviour.

**Tier 2 — a week or more each**
13. Queue callback (scheduler + lua) and wait-time announce.
14. E911: per-site address to carrier, 911 branch, on-site notification.
15. Widen `PermissionGuard` past 4 routers.
16. Group voicemail; transfer-to-voicemail; sequential ring honouring the saved order.
17. Tax/fee line shape on invoices (engine later).

**Deploy rule for every tier**: build from a worktree seeded from the live dist, never `git add -A`, verify the served chunk over HTTP, then retest with a control (audit loop: OPEN → CLAIMED → CONFIRMED).
