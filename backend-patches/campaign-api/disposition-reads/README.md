# mcm:disposition-reads:v1 — campaign-api half

CC-2 (Disposition Logs), CC-3 (queue wrap-up read-back) and CC-14 (Script Answers,
whose one missing line is in the default-api half). Prepared 19 Sep 2026.
**Not deployed.** Owner approval is required, per item and per occasion.

## What this adds to the running campaign-api bundle

| Route (campaign-api, internal) | For | Reads |
|---|---|---|
| `POST disposition/general-summary` | CC-2 card grid + filter dropdown | tenant `Disposition` (catalogue) + tenant `campaign_number` (counts) |
| `POST disposition/general-single-summary` | CC-2 drill-down table | tenant `campaign_number` |
| `POST notes-disposition/summary` | CC-3 wrap-up codes per queue | tenant `call_notes_with_disposition`, names from main `queues` |

All three are mounted with **`Auth` and nothing else** — no Joi validator. Each
handler validates its own body and answers 422 itself, so a 422 from these three
is always the handler's refusal and never a validator's. That distinction is the
whole reason the Q-2 verification reported three failures that were not real.

## Files

| File | What it is |
|---|---|
| `dispositionReads.module.js` | The module, readable. `node --check`s on its own. The patcher escapes it into the webpack wrapper; these are the bytes that ship. |
| `patch_disposition_reads.py` | The patcher. **`--check` is the default.** |
| `rollback_disposition_reads.sh` | The undo. **`--check` is the default.** |
| `deploy.sh` | Both halves in the safe order. **`--check` is the default**; `--apply` and `--reload` are separate. |
| `verify-live.sh` | Live checks, every one with a control, judged by shape. |
| `tests/disposition-reads.test.cjs` | 47 assertions against the module lifted out of the **patched bundle**. |

CC-14 needs no campaign-api change at all — that route is already live here. Its
fix is one gateway line, in `backend-patches/default-api/disposition-reads/`.

## Anchored, not rebuilt

The bundle is patched, never rebuilt. `/home/ucaas/UCAAS/mcm-repos/campaign-api`
on 215 contains **no** agent-day and **no** workforce code, both of which are live
on 181 — a rebuild from that tree would remove working features (board P0-16,
audit N9). The patcher therefore anchors on the compiled bytes:

- bundle md5 read from 181 on 19 Sep 2026: `8caf03ed1c6e52226abac783735e7a1a`
- a different md5 is **reported, not refused** — another builder's patch may have
  landed first. The anchors decide, and each is asserted to occur **exactly once**.
- a control string (`./src/zzz/not-a-real-module.ts`) must be absent, so a zero
  from these searches means something.

## Idempotence, proven

```
run 1 --apply : APPLIED   8caf03ed…  ->  32a3b8a9c81556cfff21c287cb50cfe4
run 2 --apply : ALREADY APPLIED (marker present); md5 unchanged
run 3 (default): ALREADY APPLIED (marker present); md5 unchanged
rollback      : PROVEN — marker gone, control still found, md5 back to 8caf03ed…
```

## Source twin

See `SOURCE-TWIN.md`. **The twin has not been written into
`/home/ucaas/UCAAS/mcm-repos/campaign-api`** — that checkout carries another
builder's in-flight dialler work, and the rule is one builder per file. The twin
must be folded in **with** that builder, not around them.

## Run the tests

```bash
S=/tmp/mcm-dispo && mkdir -p $S
scp root@104.194.8.181:/var/www/prod/campaign-api/dist/src/index.js $S/bundle.js
python3 patch_disposition_reads.py --apply $S/bundle.js
node tests/disposition-reads.test.cjs $S/bundle.js     # expect: all passed
```
