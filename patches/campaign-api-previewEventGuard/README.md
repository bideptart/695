# campaign-api: previewEventGuard returns a normalised failure

**Status: proven, not deployed.** The running service already behaves this way.
This patch puts the same change into the source so a rebuild stops reverting it.

## Why this exists

`campaign-api` was found running code that its own source does not produce. One
module, `src/services/previewEventGuard.ts`, differed by 64 bytes:

| | |
|---|---|
| Running service | `return { ok: false, message: contact.message }` |
| Source at `370a776` | `return contact` |

Somebody edited the running service and never committed it. **The next rebuild
from source would have silently reverted it**, with nothing to show that
anything had changed.

Both shapes satisfy the `Validation` type, so this is a normalisation rather
than a behaviour change: the caller is guaranteed to see exactly `ok` and
`message`, and nothing the inner helper happens to carry alongside them.

## How it was proven

Applied to the source at `370a776`, rebuilt, and compared with the bundle the
service is actually running:

```
             BYTES        SHA256
  running    1275133      6329b446491f277d95941b949b0a5ec9
  rebuilt    1275133      6329b446491f277d95941b949b0a5ec9
```

Byte-identical. That is the proof this patch is **exactly** the undocumented
edit and carries nothing else with it.

## Where to apply it

The repository lives on server 215 and on the live backend, not on Acepeak.
Acepeak's copy cannot push to it.

```
cd <mcm-repos>/campaign-api
git checkout 370a776        # the commit the running service was built from
git apply campaign-api-previewEventGuard.patch
```

Then commit it to the branch the running service is built from,
`fix/dialer-work-order`.

## Something else you should know

Building `campaign-api` at `370a776` reports **11 TypeScript errors**, in
`AgentDayRepository.ts` (6), `previewEventGuard.ts` (2), `AgentDayRollupModel.ts`
(2) and `CampaignRepository.ts` (1).

They are **not caused by this patch** - the error set is identical with and
without it. Webpack is configured in development mode, so it emits a bundle
anyway. Since that bundle is byte-identical to what is running, **the live
service was built with all 11 errors present.**

Worth fixing separately. Nothing here depends on it.
