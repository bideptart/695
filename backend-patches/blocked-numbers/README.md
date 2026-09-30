# Blocked numbers (Directory > Blocked) — 10 Sep 2026

The block list: any number, a prefix, or anonymous callers; calls and/or texts;
what the caller gets (out-of-service tones, voicemail, voicemail marked spam);
personal or company-wide; reason, note, who and when; hit counters.

| piece | source of truth | live on mcm-new | rollback |
|---|---|---|---|
| store + API | `/root/UCAAS/mcm-repos/contact-api` (BlockedNumberRepository, model, routes) | `dist/src/index.js` (webpack dev bundle, 05:17 UTC) | `dist/src/index.js.bak-blocked-numbers-*` |
| gateway routes + SMS gate | `/root/UCAAS/mcm-repos/default-api` (`routers/contactRoute.ts`, `controllers/SmsController.ts`, `lib/blockedNumbers.ts`) | `default-api/patch_default_api_blocked_numbers.py --apply` (05:18) | `contactRoute.js.bak-blocked-routes-20260910-051803`, `SmsController.js.bak-blocked-sms-20260910-051803` |
| switch | `patch_router_blocked_numbers.py` (+ `test_router_blocked_numbers.py`, 17 tests) | `/opt/fs-xml-api-1.2.5/dialplan_service.py` (05:18) | `dialplan_service.py.bak-blocked-numbers-20260910-051835` |
| website | `src/lib/contact-blocking.ts`, `src/pages/directory/blocked.tsx`, `src/components/custom/block-number-button.tsx` | `/home/mycountrymobile-web/dist` | `dist.bak-blocked-20260910-*` |

Proven live 10 Sep on TestersCompany (+15155814131): company block → SIT + 603;
personal voicemail block → `vm_target_extension=1000`; anonymous → 603; texts-only
prefix lets calls through and stops texts; AGENT blocking for the company → 403;
hits counted; update/remove work; test entries removed afterwards.

Traps: the router caches the answer per caller for 60 s, negative results too.
contact-api on the box answers only to Host `localhost` (not 127.0.0.1).

## Round 2 (10 Sep, morning): blocked calls in reports + a loader outage found on the way

| piece | patch | live on mcm-new | rollback |
|---|---|---|---|
| loader: blocked call = status BLOCKED / SPAM, never missed | `cdr-ingest/patch_cdr_blocked_status.py` | 07:27 UTC | `/opt/cdr-ingest.py.bak-blocked-status-20260910-072719` |
| loader: jitter/MOS/percentages clamped to their columns | `cdr-ingest/patch_cdr_quality_clamp.py` | 07:27 | `.bak-quality-clamp-20260910-072719` |
| loader: a no-audio merge carries every MERGE_COLS key | `cdr-ingest/patch_cdr_merge_quality_keys.py` | 07:29 | `.bak-merge-quality-20260910-072926` |
| tenant-api: Blocked direction filter, `blocked_calls` stat, Missed excludes blocked | `tenant-api/patch_calllist_blocked.py` | 07:30 | `CallListRepository.js.bak-blocked-calls-20260910-073010` |
| website: Blocked tab/filter/status on call history, Ban icon | src edits | bundle `index-BFSAQh-a.js` | `/home/mycountrymobile-web/dist.bak-blocked2-*` |

**Outage found:** `cdr-ingest` had failed on every 10 s tick since 9 Sep ~19:00 UTC
(jitter_max_variance 1666121.13 > decimal(8,2)), then on the merge path
(KeyError 'mos' when neither leg carried audio). 52 records were queued; all
drained at 07:27-07:29, 0 failures since. Both bugs came with the 9 Sep QoS capture.

**Trap:** tenant-api call-list reads `request.filter` (singular); `filters` is silently ignored.
The stats query reads from a derived table `(SELECT sipcall_id, direction, billsec,
is_voicemail[, status] ... GROUP BY sipcall_id)` - any new column used in a count must be added there.

## Round 3 (10 Sep, 08:20 UTC): reach - who may block for which numbers

Reference rule (Dialpad: user-level blocks; shared-line admins block on the shared
line; our 9 Sep scope decision): reach is derived from the role.

| role | may block for |
|---|---|
| ADMIN (owner), MANAGER with stored company scope | whole company, any line |
| MANAGER | the numbers at their location(s) |
| SUB-ADMIN (group admin) | the numbers routed to the departments they run |
| SUPERVISOR | the numbers routed to the departments they belong to |
| AGENT | their own numbers (the personal line) |

Pieces: contact-api line `shared` + `dids`/`did_digits`/`line_key` (unique index re-keyed,
`syncIndexes`); default-api `lib/blockReach.js` (`computeReach`, `reachAllows`, 21 tests in
`tests/blockReach-test.cjs`), `POST /api/contact/blocked/reach`, `/blocked/add` gated;
router v2 (`patch_router_blocked_numbers_v2.py`, 18 tests) keys shared blocks on the dialled
number; SMS gate keys on SMS_DST_ADDR; website: reach-driven "Whose numbers" + line picker.

Rollback stamps: contact-api `index.js.bak-blocked-shared-*`; default-api
`contactRoute.js.bak-blocked-reach-20260910-082022`, `SmsController.js.bak-blocked-shared-sms-20260910-082022`,
`lib/blockedNumbers.js.bak-blocked-reach-*`; router `dialplan_service.py.bak-blocked-shared-20260910-082024`.
Note: a group admin who runs no department with a number is refused with a sentence saying so
(TestersCompany's 7229 is in that state); the positive group path is covered by the unit tests.
