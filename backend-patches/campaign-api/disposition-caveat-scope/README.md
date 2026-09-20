# CC-18 — scope the agent-name caveat to the rows actually counted

**Marker:** `mcm:disposition-caveat-scope:v1`
**Target:** `/var/www/prod/campaign-api/dist/src/index.js` on **181** (`104.194.8.181`)
**Status:** prepared and tested. **NOT DEPLOYED.** Awaiting the owner.

---

## In plain English

When a supervisor asks "which wrap-up codes did my queues use?", the system
answers with the counts **and a warning underneath**. The warning says the
agents' names were thrown away when the codes were saved, so only their
extension numbers are known.

That warning is still true today — but it is true by accident, and it will stop
being true without anybody touching it. On 20 September the fix that saves the
name (CC-13) went live, so every code saved from now on **will** carry the
agent's name. The Auditor checked the same day and found **no code has been
saved anywhere on the platform since**, so for the moment every record really is
name-less and the warning happens to be right.

The problem is that it is not *checking*. It prints itself on every single reply,
whatever the data says. The first time somebody saves a code, it starts lying,
and nothing will notice.

**This change makes the warning look before it speaks.** It counts how many of
the rows in front of it actually have a name, and:

- if they all have one, it says nothing;
- if some do not, it says exactly how many — "4 of 7 counted rows carry no agent
  name" — instead of claiming it about all of them.

Nothing else changes. The counts themselves were always correct and are
untouched.

## Why counting, and not a date

The obvious alternative was to reword it as *"rows saved before 20 September are
identified by extension only."* That was the original suggestion and it is worse:

- a date has to be typed in by hand, and typed in **correctly**;
- it has to wait for CC-13 to deploy, and be edited if that date moves;
- **it would already have been wrong, twice over.** CC-13 deployed unannounced at
  03:59 UTC on 20 September, part-way through this work, while the follow-up was
  still being written on the assumption that it had not — so the date would
  have been guessed. And the Auditor then found no row has been saved since, so
  *"rows saved before 20 September are identified by extension only"* would be
  **actively misleading**: every row is extension-only, including the ones after
  that date, because there are none.

A count needs no date, needs no coordination, and corrects itself.

It also makes this patch **order-independent**. Run it against a bundle where
CC-13 is absent and no row carries a name, so `namedRows` is 0 and the caveat
fires on every reply exactly as it does today. It can therefore be deployed
before, after, or instead of CC-13 without changing behaviour until there is
something to change it for.

## What it changes

Five edits, all inside CC-3's `queueWrapupSummary`:

| # | Change |
|---|---|
| 1 | `let namedRows = 0;` beside the existing `rowsCounted` / `timedRows` |
| 2 | a `named` accumulator on the existing `$group`, counting rows whose `disposition.fullName` is a non-empty string |
| 3 | `namedRows += Number(g.named || 0);` in the fold loop |
| 4 | the unconditional `caveats.push(...)` becomes `if (rowsCounted > 0 && namedRows < rowsCounted)`, and the sentence reports the count |
| 5 | `totals.named_rows` is exposed, so a reader can check the sentence against the numbers |

Additive only. No field is renamed or removed, so nothing that reads this
response today can break.

## Running it

```bash
# dry run — the DEFAULT, writes nothing
python3 patch_disposition_caveat_scope.py /var/www/prod/campaign-api/dist/src/index.js

# or through the deploy wrapper
./deploy.sh                    # dry run
./deploy.sh --apply            # write, restart nothing
./deploy.sh --apply --reload   # write, then restart campaign-api
```

```bash
# tests — the second argument is the before/after control and is NOT optional
node tests/disposition-caveat-scope.test.cjs <patched-bundle.js> <unpatched-bundle.js>
```

```bash
# undo
./rollback_disposition_caveat_scope.sh            # say what would happen
./rollback_disposition_caveat_scope.sh --apply --reload
```

`--check` is the default on every script here, per board P0-21.

## Proof

Anchored on the running bundle read from 181 on 20 Sep 2026, `2d160752…`, with
CC-3 and CC-13 both already live — not on a source tree, because the campaign-api
checkout on 215 is behind production (board P0-16).

**Dry run**

```
md5 before  : 2d160752c889ca949276b69f3b1078c9
control     : an invented string occurs 0 times (must be 0)
control     : 'queueWrapupSummary' occurs 5 times (must be >= 1)
requires    : CC-3 disposition reads ('mcm:disposition-reads:v1') occurs 2 time(s)
anchor      : all five present exactly once
untouched   : mcm:disposition-agent-name:v1=1 unchanged
node --check: PASS
md5 after   : 27bb810a6cb390d04d3e8df0a878ad64 (predicted)
```

**Idempotence** — second run is a no-op, md5 unchanged, exactly one backup:

```
APPLIED   backup: …bak-dispositioncaveatscope-20260920-052027
md5 after : 27bb810a6cb390d04d3e8df0a878ad64
=== SECOND RUN ===
ALREADY APPLIED (marker 'mcm:disposition-caveat-scope:v1' present); md5 unchanged
```

**Rollback, bit-for-bit**

```
--check (default) : CHECK ONLY — nothing changed.
--apply           : restored md5 2d160752c889ca949276b69f3b1078c9
                    PROVEN: marker gone, control 'queueWrapupSummary' found 2 time(s),
                            survivors intact, md5 == backup
run again         : marker not present — already rolled back. Nothing to do.
```

The rollback **refuses** if restoring its backup would remove CC-3's or CC-13's
marker as a side effect.

**Tests — 31 checks, all passed.** The code is lifted out of the bundle and the
real `queueWrapupSummary` is called; nothing is retyped. The checks that make a
pass mean something:

| Control | Result |
|---|---|
| a malformed date is refused 422 by the real validator, so the harness reaches the code | PASS |
| a session with no company is refused 422 | PASS |
| the `named` accumulator is really in the pipeline handed to the driver | PASS |
| the neighbouring wrap-duration caveat still fires, and still stays silent when it should | PASS |
| the truncation caveat still fires above MAX_ROWS | PASS |
| **before/after: UNPATCHED, every row named, the caveat fires anyway — the suite can see the defect** | PASS |
| **before/after: UNPATCHED has no `named` accumulator and no `named_rows`** | PASS |
| CC-3's and CC-13's marker counts are identical in both bundles | PASS |

Run without the control bundle, the suite **skips those checks loudly and says
`NOT A FULL RUN`**, so a partial run cannot be mistaken for a complete one.

## Honest limits

- **Not deployed.** Nothing on 181 has been written by this work. Every run
  against it was read-only.
- **The MongoDB expression is not behaviourally proven.** The suite proves the
  `named` accumulator is present, well-formed and sent to the driver, and proves
  every JavaScript decision that hangs off the number it returns. It does **not**
  prove MongoDB evaluates it as intended, because that needs a database
  connection this work was not given — the same policy boundary CC-13 hit.
  `backend-patches/campaign-api/disposition-agent-name/count-affected.mongo.js`
  is the read-only way to settle it for whoever has credentials.
- **No source twin.** Like CC-3 and CC-13, this is a dist patch and will be lost
  by the next real build of campaign-api. See those rows' `SOURCE-TWIN.md`; the
  same unresolved problem applies.
- **Not CONFIRMED.** A builder does not promote their own row.
