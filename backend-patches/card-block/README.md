# Card block for named companies (default-api, 104.194.8.181)

Owner instruction, 23 Sep 2026: the 24 internal `@ucaas.co.in` tester companies
(converted from trial to paid that day, no cards on file) must never be able
to add a card, so they can never be charged.
Owner, 24 Sep 2026: Unified Testing 33 and 44 (made paid that day) join the
list, so it now holds 26 companies.

Status: **TESTED** on a copy of the live dist on 215. **Not deployed.**
Deploying needs the owner's separate yes.

## What it does

`CardBlockGuard.js` is installed as `dist/middlewares/CardBlockGuard.js`. It reads
a list of company UUIDs from
`/var/www/prod/default-api/config/card-blocked-companies.json`, which sits outside `dist`.
The file is checked again every 5 seconds, so a company can be added or removed
without a deploy or a restart.

- If the file is missing at start-up, no company is blocked.
- If the file is malformed or deleted later, the last good list stays in force.
- To lift the block, write `[]` to the file. Do not delete it.

A blocked company gets HTTP 403 `{ "success": false, "message": "Card payments are
disabled for this account. Contact support." }`, the same shape as the existing
trial block on `/api/card/add`.

| Layer | Where | Guard |
|---|---|---|
| Routes, always | `/api/card/add` (after the trial block), `/api/card/set-default`, `/api/payment/charge`, `/add-fundV2`, `/plan-renew`, `/upgrade-trial-plan`, `/initial-plan-payment` (no login; company comes from the body) | `cardBlockAlways` |
| Routes, only when the body carries card data (`payment_method_id`, `payment_method`, `paymentMethodId`, `card_id` or a card `type`, at the top level or in `payment`) | `/api/did/create-order`, `/api/didw/order`, `/api/didw/create-order`, `/api/fax/buy-did-numbers`, `/api/plan/buy-extra-storage`, `/api/user/add-member`, `/api/user/buy-license`, `/api/company-addon/buy`, `/api/auth/purchase-did` | `cardBlockWhenCardInBody` |
| Helpers (backstop) | `stripeHelper.createPaymentIntent`, `stripeHelper.saveCard`, `CommonHelper.saveCard` return `{success:false}` before any Stripe call | `isCardBlocked` |
| Webhook | both `isSavedForFutureUse` branches in `paymentStatusWebhook` skip writing a `cards` row | `isCardBlocked` |
| Crons | `renewPlanCron` treats a blocked company as having no card; `autoRechargeLowBalanceHandler` skips it. DID, storage and add-on renewals go through `createPaymentIntent` | `isCardBlocked` |

With the conditional routes, adding members without payment, free DID claims and
similar actions keep working for the testers.

## Files

- `CardBlockGuard.js`: the module installed verbatim (no TypeScript source exists for these dist files).
- `patch_card_block.py`: the patcher. It does a dry run by default. `--apply` writes, and `--rollback STAMP [--apply]` restores. Every anchor must match exactly once or nothing is written. Each file is backed up as `<file>.bak-card-block-<stamp>` and checked with `node --check`. If any check fails, everything written in that run is put back. A second `--apply` is a no-op. The manifest is written to `dist/middlewares/CardBlockGuard.js.card-block-<stamp>.manifest.json`.
- `build_list.py`: turns a UUID-per-line file into the list JSON. It refuses anything that is not a UUID, any duplicate, and a wrong count.
- `test/card-block.test.cjs`: the behaviour tests, run against a patched copy of the dist. Stripe and every other npm package are stubbed.

## Test (on 215, never on 181)

```
S=$(mktemp -d); rsync -a --exclude='*.bak*' --exclude='*.map' mcm-api-new:/var/www/prod/default-api/dist/ $S/dist/
python3 patch_card_block.py --dist $S/dist            # dry run
python3 patch_card_block.py --dist $S/dist --apply
python3 patch_card_block.py --dist $S/dist --apply    # must print "nothing to do"
node <rc2 checkout>/scripts/module-load-gate.cjs $S --service default-api
node test/card-block.test.cjs $S/dist                 # 82 passed, 0 failed
```

## Deploy (needs the owner's yes; nobody else deploying)

1. On 181, check the host: `hostname -I` must start with `104.194.8.181`. Check no other deploy is in progress.
2. Copy this folder to `/root/patches/card-block-20260923/` on 181.
3. Build the list:
   `L=/var/www/prod/default-api/config/card-blocked-companies.json; python3 build_list.py /root/backups/card-block-list-20260924/uuids.txt --expect 26 --note "team testers, owner 23-24 Sep" > $L.new && mv $L.new $L && chmod 644 $L`
4. Repeat the Test section from 215 against a fresh rsync of the live dist.
5. `python3 patch_card_block.py` (dry run: 14 files, guard `install`), then `python3 patch_card_block.py --apply`. Write down the stamp.
6. Load check from the live tree before reloading:
   `cd /var/www/prod/default-api && node -e 'const g=require("./dist/middlewares/CardBlockGuard");console.log(g.blockedCompanyCount())'` must print `26`.
7. `pm2 reload default-api`. Then check that the process start time is newer than the patched files' mtimes, that the restart count is steady after 60 s, and that `pm2 logs default-api --lines 80` shows no load errors.
8. Live check, with no Stripe call:
   - As one tester, `POST /api/card/add` with `{"payment_method_id":"pm_fake"}` must return 403 with the message above.
   - As a non-listed company, `POST /api/card/add` with `{}` must return the validator error, not the card-block message.
   - `cards` rows for the 26 must still be 0.

## Rollback

- To lift the block only, write `[]` to the list file. It takes effect within 5 s, with no restart.
- To remove the code: `python3 patch_card_block.py --rollback <stamp>` (dry run), then add `--apply`, then `pm2 reload default-api`. The rollback refuses if any patched file has changed since.
- Never delete `dist/middlewares/CardBlockGuard.js` on its own. Patched files `require` it, so the API would not start.
