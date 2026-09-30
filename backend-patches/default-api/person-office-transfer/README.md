# person-office-transfer — IT IS A DEPLOYABLE, and it is step 9b

**Status: TESTED.** Not CONFIRMED, not MERGED, not DEPLOYED.

RC2 listed this package as *"not in any chain"*, which reads like *"not a
deployable"*. It is one. It installs two new files and adds one route:

| File | What |
|---|---|
| `dist/helpers/personOfficeTransfer.js` | NEW — the pure decision |
| `dist/controllers/PersonOfficeTransferController.js` | NEW — the handler |
| `dist/routers/userRoute.js` | EDIT — one require and one route |

What it stood down from is a **different file**: `dist/controllers/UserController.js`,
whose edit is handed on by document in `HANDOVER-update-refusal.md` because one
lane owns one file. Standing down from one file is not standing down from the
package.

## Where it goes in the order

**Step 9b — LAST on `routers/userRoute.js`**, after `account-people-truth`,
which is the only other package in this release that writes that router.
`scripts/prove-deploy-chains.sh` replays it there and rolls it back in exact
reverse, on the same replica as every other hop.

| Live file | before | after |
|---|---|---|
| `routers/userRoute.js` | `2d113c9e` (after `account-people-truth`) | `d3813123` |

Its pin names two positions, both measured on host 215 against a replica of
181's 21 September bytes:

| md5 | position |
|---|---|
| `ac41dd7ede656e708d5925be91fea952` | live on 181, nothing applied |
| `2d113c9eb4c6eaed102cc286d7324ef3` | after `account-people-truth` |

Anything else exits **3** and says DRIFT — nothing comes after this package on
this file, so an ordering mistake is not one of the ways it can fail.

`ROOT` is the **default-api root**, not the dist:

```
python3 patch_person_office_transfer.py /var/www/prod/default-api            # check
python3 patch_person_office_transfer.py /var/www/prod/default-api --apply    # write
bash rollback-person-office-transfer.sh /var/www/prod/default-api --apply
```

## The honest limit — the route has no caller

`src/lib/person-transfer.ts` is built and tested, but
`src/pages/admin-settings/people/update-forwarding/index.tsx` still posts
`site_uuid` to `/api/user/update`. **Deploying this adds a working endpoint that
nothing calls.** It does not by itself stop the edit drawer saying it moved
somebody — that is the `UserController.update` refusal in
`HANDOVER-update-refusal.md`, and it is **not written and not applied**.

## What it meets

Dry run is the default and writes nothing under the target (whole-tree
fingerprint) · explicit `--apply` · backup in the same step · idempotent ·
two-phase, md5-verified apply **and** rollback · a foreign file or tree refused
exit 3 · the marker the rollback looks for is the one the patcher writes · no
hand steps except the restart.

`tests/lifecycle.test.cjs` drives all of it, in the core gate. Its case is the
two-phase one: the router is the LAST target, so a refusal on it must leave the
helper and the controller **uninstalled**, with the untampered replica beside it
as the control.

`tests/parity.test.cjs` is the other half — the hand-written CommonJS twin
installed into the dist must answer exactly as `src/lib/person-transfer.ts`
does. Also in the core gate.

**Nothing here has been installed, restarted or run on any host.**
