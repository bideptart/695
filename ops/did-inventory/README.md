# The number warehouse programs

**Rescued into version control on 22 September 2026.** Until that day these two
files existed on **one disk and in no repository anywhere** — `/opt/did-inventory/`
on 181 (`104.194.8.181`). `stock-inventory.js` spends real money at the carrier.
Losing that disk would have lost the program that buys our phone numbers.

## What runs where

**The copy that runs is the one on 181, not this one.** These are a faithful
backup, byte-for-byte:

| File | sha256 (first 16) | Size | Modified on 181 |
|---|---|---|---|
| `stock-inventory.js` | `75ba11303e713ad3` | 13,155 | 2026-09-16 13:24:18 |
| `repair-tollfree-trunk.js` | `8be662a2a6f49492` | 3,290 | 2026-09-11 10:58:17 |

Verified by taking the sha256 on both machines and comparing. Three older
`.bak-*` copies sit beside them on 181 and were deliberately not brought across —
they are supersed versions, not history worth keeping.

**Nothing deploys from here.** If you change a file in this folder, it has no
effect until someone copies it to `/opt/did-inventory/` on 181. Keep the two in
step, and re-check the fingerprints above when you do.

## `stock-inventory.js` — buys numbers into the shelf

Fills `did_inventory` in `mycountrymobile_db` on 181, the table that holds
numbers the business owns before any customer has bought one. It mirrors the
production purchase path in `didHelper.ts` exactly:

    findDID -> placeDidOrder -> dids?filter[order.id] -> addTrunk

The trunk step is not optional — a number with no voice trunk cannot receive
calls.

**It is run by hand.** There is no cron, no timer and no screen. Someone logs
into 181 as root and types it. The super-admin console can watch the shelf but
has no button that fills it.

**Two safety properties worth not breaking:**

1. **It is a dry run unless you pass `--apply`.**
2. **The inventory row is written with `status='ordering'` and the carrier's
   `available_did` id BEFORE any money is spent.** That column is `UNIQUE`, so a
   crash, or a second run racing the first, can never buy the same number twice.

There is a hard cap of **10 numbers per run** that `--limit=N` can lower but
never raise.

**Policy as of 16 September 2026, written into the file:** local numbers only.
No toll-free is bought any more; the 10 bought on 11 September stay on the shelf
until they sell. The targets are sized against the *unsold* local shelf, so a run
against a full shelf buys nothing.

## `repair-tollfree-trunk.js` — a one-off repair

Attaches a voice trunk to toll-free numbers that were bought without one. It is a
fix for a specific past problem, not part of normal operation.

## Credentials

Both files read every secret from the environment — `DID_WW_URL`, `DID_WW_KEY`,
`DIDWW_VOICE_TRUNK`, `DIDWW_CAPACITY_POOLS`, `DIDWW_SHARED_CAPACITY_GROUP`, and
the `DB_*` pair — via `dotenv`. **Nothing is hardcoded**, which is why they are
safe to keep here. Checked by searching both files for password, secret, key,
token and credential before committing, against a positive control that matched
and an invented control that returned zero.

## The known gap this does not fix

`did_inventory` and the ownership record `did_numbers` **never speak again after
a sale**. When a customer releases a number, the warehouse is not told, so rows
stay marked `sold` to a company that no longer has them. That is written up in
`docs/NUMBER-LIFECYCLE-MAP-2026-09-22.md` §5.7, and it is a defect in the model,
not in these two files.
