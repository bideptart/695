# Unified verification — 18 September 2026

## Outcome

The DND save behavior, stale routing-cache window, and duplicate incoming-call presentation logic were fixed and deployed platform-wide. This is **not a full-platform end-to-end sign-off**.

## Changes and deployment

- My Phone DND now saves immediately using the existing authenticated settings API. It reads the current rules before merging only DND, reads them back after saving, shows a pending state, disables repeat saves, and reports errors rather than claiming success. Other unsaved form controls are not submitted by this switch.
- The direct-call router reads fresh person rules for each lookup instead of reusing the five-second cached record.
- The incoming banner excludes the active ringing session when its dialer is already visible. Hidden-dialer and other waiting-call alerts remain available. Desktop notification/title effects remain unchanged.
- Corrected the DND routing summary and Forward All precedence wording. Removed the call-waiting claim from the summary when DND/Forward All diverts the call.
- Source: server 215, `/home/ucaas/mycountrymobile-web`.
- Frontend built and published to `/home/mycountrymobile-web/dist`, retaining old assets and backups. The public browser visibly loaded the changed controls and final summary.
- Switch patch deployed to `/opt/fs-xml-api-1.2.5/dialplan_service.py` on API/switch host. Service restarted; health endpoint returned OK.
- TypeScript build check passed; two Vite production builds passed. Existing CSS-import/chunk-size warnings remain.

## Checks completed this run

| Check | Result | What it establishes |
|---|---|---|
| DND save and alert-visibility regression tests | 9 passed | On/off read-back, failed-write/mismatch handling, preserving unrelated rules, hidden/open dialer and waiting-call selection |
| Fresh routing-record regression | 1 passed | Next lookup reads the new DND setting; the same test fails against the pre-change live source |
| Current direct-call decision matrix | 14 passed | DND, legacy DND block, forwarding precedence, avatar DND, busy presence, call waiting, personal hours, blocked caller, after-ring, ring-time cap, invalid destination; external dependencies mocked |
| Central identity | 15 passed | Unit/source-contract tests, not real cross-product rename tests |
| Central company profile | 9 passed | Unit/source-contract tests |
| Central office policy | 20 passed | Policy hierarchy, locks, tenant scope and source-contract tests |
| AI consumer | 19 passed | Contract/signature/version/integrity logic tests |
| Browser DND save | Passed | Switch saves without pressing Save call handling; saved state survives reload |
| Live routing XML, DND off | Passed | Direct line generates a ringing bridge to the owner's extension |
| Live routing XML, DND on | Passed | Same direct line generates voicemail without a ringing bridge |
| Actual incoming routing log | Observed | At 14:59:44 UTC, a new external incoming request was routed by the DND rule to the owner's voicemail; caller audio/recording was not inspected |
| Real popup test | Inconclusive | Bounded internal loopback call returned NORMAL_CLEARING before the browser displayed it; test channel no longer exists |

Total: **87 passing targeted automated checks**, plus browser and live routing observations above. These are not 87 end-to-end user workflows.

## Wider Central Command production checks (read-only)

- Identity: 150 published deliveries each to AI, billing, campaign, PBX and video.
- Company: one published delivery to each of those five consumers.
- No pending/retry/processing/dead-letter deliveries in the queried ledger.
- All 12 registered event/consumer pairs had recent heartbeats (1–3 seconds at observation).
- AI receipts: 149 identity and one company receipt, zero reported drift.
- Office-policy consumers are registered, but there were no office events/receipts in these results. Registration alone does not prove a real office-policy save propagated successfully.

## Failures and remaining verification

Additional live failures/gaps observed during the user's own concurrent tests:

- The Phone voicemail player displayed **Unable to play media** for a newly received voicemail. The list showed completed voicemail entries, so listing/routing is working, but playback is not signed off. A later DOM check found the protected-media audio element without a loaded source; the precise API/storage failure is not yet established. Do not treat an entry in the list as proof its audio is playable.
- The deployed browser logged **VITE_AI_SOCKET_URL is not set — Copilot will be unavailable**. Central AI event-consumer delivery is working, but that is a different path from live call Copilot. Live Copilot is not fully configured/verified.
- The user was actively navigating and testing voicemail while these observations were taken. No playback, assignment, note or resolution controls were changed by this verification work.

The old 77-case `backend-patches/fs-xml-api/test_person_rules.py` suite is **not green**: unchanged live code produced 53 failures; the candidate produced 57. Examples include outdated exact dial-string/carrier-profile expectations and cache assumptions. The new fresh-read policy intentionally conflicts with old caching expectations. These failures have not all been independently classified; do not dismiss the entire suite as harmless or use it as a release sign-off.

Still needs end-to-end verification:

1. One real incoming call with DND off to visually verify exactly one answer panel; hidden-panel and simultaneous-call behavior.
2. DND voicemail audio, recording, delivery and playback; desk/mobile devices and caller experience.
3. Transfers, queues, IVR, forwarding, after-hours and call waiting with controlled endpoints. My Phone DND currently governs **direct calls**; it does not promise to suppress every queue/menu delivery.
4. A real office-policy change through UI → API → outbox → consumers → effective behavior.
5. Real identity/company edits reflected in an active video meeting, campaign screens, PBX caller display, billing display, audit and reconciliation views.
6. Controlled failed-delivery/replay, bulk-office rollback and all-customer rollout scenarios in an isolated test tenant/environment.

The earlier broad completion claim must not be interpreted as proof that all these workflows were tested.

## Account state and recovery

- DND was enabled at the end of testing; other call-handling controls were not deliberately changed. No role assignments changed.
- The short internal test did not dial an external person or use a carrier destination.
- Frontend preimages, previous index and overwritten-file backups are in the canonical `backend-patches/dnd-call-verification` package. No old hashed assets were deleted.
- Switch preimage is in that package and `/tmp/dnd-verification.ZhoPxC/dialplan_service.before.py` on the switch host.
- Existing full-record call-forwarding API semantics remain; cross-tab simultaneous writes are not proven conflict-safe by these tests.
