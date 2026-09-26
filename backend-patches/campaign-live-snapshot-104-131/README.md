# campaign-live-snapshot-104-131 — the live campaign monitor

**Status: prepared and tested, NOT applied** (awaiting owner approval, 2026-09-26).

**Fault:** the portal's live campaign monitor polls `POST /api/campaign/live/snapshot`; on
104.131.68.96 default-api has no such route, so it answered 404 (23 of 36 real calls
25-26 Sep; the rest 429/204). campaign-api there already serves `live/snapshot`.

**Change:** one route in `routers/campaignRoute.js`, forwarding to campaign-api — ported from
104.194.8.181 (added 13 Sep for the same symptom). 181 wrapped it in
`RequirePermission("campaign.action.summary", { mode: "report" })`: report mode logs and never
blocks, and that shadow layer (MCM_PERM_SHADOW_V2) is not on this host, so the route carries
AuthMiddleware — the check that was effective on 181. campaign-api applies its own Auth and
scopes the snapshot to the caller's company. **Owner decision pending:** enforce
`campaign.action.summary` here once the permission layer is on this host.

**Additive only:** the patcher inserts one block before `exports.default = campaignRoute;` and
asserts the file minus the block equals the original. md5 `81714dfd…` → `ca29ef5e…` (predicted).

**Tests** (`tests/test_live_snapshot.js`, staged copy on the host): 7/7 — all 40 existing
campaign routes kept, exactly one added, AuthMiddleware then handler, forwards body+auth,
200/404/500 relays.

    bash apply.sh            # check      bash apply.sh --apply    # patch, restart, verify 401 (auto-restore)
