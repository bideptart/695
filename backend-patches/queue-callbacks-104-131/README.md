# queue-callbacks-104-131 — in-queue callbacks, restored on 104.131.68.96

Marker in every patched file: `mcm:queue-callbacks:v1`. Prepared 2026-09-26.
**Applied live 2026-09-26 13:01Z on 104.131.68.96, owner-approved** (`bash apply.sh --apply`).

| File | before | after | backup |
|---|---|---|---|
| campaign-api dist/src/index.js | `1ce419dd…` | `9528fe42…` | `index.js.bak-queuecallbacks-20260926-130100` |
| default-api routers/callQueueRoute.js | `c97c5870…` | `8b5a8727…` | `….bak-queuecallbacks-20260926-130111` |
| default-api controllers/CallQueue/CallQueueControllerNew.js | `dfbf5d55…` | `bd14fa3c…` | `….bak-queuecallbacks-20260926-130111` |

The two default-api files had moved since the check run (another session added
`agent/duty/idle-settings` at 09:54Z, backup `.bak-idlesettings-20260926-095401`); the
anchors still held exactly once, the patch went on top, and that route is still present.

After: verify-live 6/6 PASS; 0 crashes in either service; real portal traffic on
`/api/call-queue/callbacks/list` went 404 (857 today before 13:01) -> **200 every ~10 s from
13:01:26** (one 502 at 13:01:15 during the default-api restart).

## Fault

The portal's Call Queue > Callbacks panel calls `POST /api/call-queue/callbacks/list`
(src/services/api/routes.tsx `CALL_QUEUE_CALLBACKS_LIST`, plus `…/cancel`). On
104.131.68.96 that answered **404 "Cannot POST" on 741 of 741 calls** (api2 log,
2026-09-25 10:33Z → 2026-09-26). It was the single largest missing-route failure on api2.

Cause: the host came up on 2026-09-25 with an older default-api and campaign-api than
104.194.8.181 ran. The feature existed on 181 in both services and nowhere else — no
source branch of either repository carries it.

## What this restores (ported, logic unchanged, from 181)

| Half | Where on 181 | Change here |
|---|---|---|
| campaign-api | rescue-20260921/live-src-20260921: QueueCallbackModel, QueueRepository.listCallbacks/cancelCallback, QueueController, queueCallbackCancelValidation, two routes | one new webpack module `./src/services/queueCallbacks.ts` + two route lines before `queue/agent/status` |
| default-api | live-bytes-181 20260921T1806Z / 20260922T0758Z / 23 Sep copy (identical callbacks lines in all three) | two methods before `forwardToCampaignApi()` in CallQueueControllerNew.js, two route lines after `/queue-involvement` in callQueueRoute.js |

Behaviour, as on 181: list = this company's open callbacks (`pending|dialing|answered`) from
the main-DB `queue_callbacks` ledger, oldest place first, 500 cap, optional `queue_uuid`;
cancel = admin only (`RequireAdmin`), own company, open only, row kept and marked
`cancelled` with `by` = user; unknown/closed id → 404.

Two deliberate differences from 181, both to avoid touching anything else:
- the Mongo model is registered on first use on the same main connection, instead of in
  `loadMainModels` — so `ModelLoader` is not edited;
- `autoIndex: false` on the schema, so a read endpoint never builds indexes on a collection
  another service (queue-agent-service) owns.

## Additive only — proven

- campaign-api: patched bundle minus the two insertions is **byte-identical** to the live
  bundle (9,533 + 628 bytes added, 0 changed). `md5 1ce419dd… → 9528fe42…`.
- default-api: each file differs from live by exactly its insertion (the patcher refuses
  otherwise). Router `0153aa72… → e1d6e0d4…`, controller `ae41b502… → 03ab343f…`.
- This host's own work is untouched: the method-binding constructor in
  CallQueueControllerNew, its `forwardToCampaignApi`, all 22 existing call-queue routes.

## Tests (run on 104.131.68.96, staged copies, nothing live touched)

- `campaign-api/tests/test_queue_callbacks.js` — 25/25. Loads the module from the PATCHED
  bundle bytes with the bundle's real ResponseModel/BaseController/HttpException/ApiErrors and
  the real mongoose + joi; only getMainDB() is faked. Covers scoping, statuses, ordering, cap,
  queue filter, row shape, 422/404 paths, validation bounds, model registration once.
- `default-api/tests/test_gateway.js` — 12/12. Loads the staged patched router + controller
  (node_modules symlinked); all 22 existing routes still registered, exactly 2 added, placed
  as on 181; real handlers end to end with only CampaignApiService.callCampaignApi stubbed.
- `verify-live.sh` — credential-less probes (401 = routed, 404 = missing). Before: controls
  PASS, 4 callbacks probes FAIL (404).

## Apply / verify / roll back

    bash apply.sh             # check only: stages on the host, both patchers vs LIVE files
    bash apply.sh --apply     # campaign-api (patch, restart, verify) then default-api (same)
    ssh mcm-backend-new bash /root/patches-staged/queue-callbacks-104-131/<stamp>/rollback.sh

Each half is rolled back automatically if its verify fails. Restarts: campaign-api once,
default-api once (a few seconds of 502s on api2 each, as with every restart).

## Compatibility with other pending patches (checked 2026-09-26 against the patched bytes)

- `campaign-api/disposition-reads` — still applies cleanly on top (7 anchors, parses).
- `default-api/disposition-reads` — still applies cleanly on top (4 files, parses).
  It adds `notes-disposition/summary`, the third route 181 had in this file; kept out of
  this patch on purpose (separate, owner-gated package).
- `contact-center-authz/patch_queue_scope_guard.py` (MCM_QUEUE_SCOPE_V2) — **already
  refuses on this host without this patch** (md5-pinned to 181 files: callQueueRoute,
  tenantRoute, campaignRoute, WorkdayPermissionGuard, workdayPermissions). When it is re-cut
  for 104.131.68.96, cut it against the post-queue-callbacks bytes (router `e1d6e0d4…`).
  On 181 (23 Sep) the callbacks routes were not wrapped by the queue-scope guard.

## Risks to know before the next deployment

1. **A rebuild from source drops this** (and every other dist-only patch): neither repo has
   the feature. Reconcile into source before any rebuild of either service.
2. **queue-agent-service's `/opt/queue-agent-service/.env` on disk disagrees with the running
   process**: the file says the DigitalOcean managed Mongo and `CALLBACK_DISPATCH=0`; the
   process runs on local 127.0.0.1:27017 with dispatch on (its log: `callback scheduler
   started, dispatch: true`). A restart that reads the file would move the writer to another
   database — this list would then show nothing — and switch callback dispatch off.
3. The ledger held 0 rows on 2026-09-26, so the panel will show an empty list until a
   caller opts for a callback.
