# C12 — the company caller-ID name, and a number's override of it

**Status: TESTED. Not CONFIRMED, not DEPLOYED.** Nothing in this directory has
been installed, copied to, or run on 181. The patcher has been rehearsed
against a byte-identical copy of the live file, taken read-only.

> **The deploy order for EVERY C12 package is in one place:**
> `backend-patches/default-api/c12-service-half/README.md`, §10. This package
> is step 6 of it, and it must not go first: the switch reads columns that
> nothing writes until default-api is installed at step 3.

## What is already on the switch

`dialplan_service.py` on 181 already has a **location** caller-ID rule:
`site_caller_id_rule()` reads `sites.caller_id_type` and `sites.caller_id_name`,
and `site_caller_id_actions()` turns `CUSTOM` into an
`effective_caller_id_name`, `MAIN` into the company's main number, and `BLANK`
into a privacy request. That works. Nothing here changes it.

## What is missing, measured

Read on **181**, live, read-only, 21 September 2026:

| Column | State |
|---|---|
| `sites.caller_id_name` VARCHAR(15) | **exists**, and the switch reads it |
| `companies.caller_id_name` | **does not exist** |
| `did_numbers.caller_id_name` | **does not exist** |

So this package adds the two ends the location rule sits between.

## Precedence

```
the number's own name   ->  wins
the company default     ->  otherwise
neither                 ->  exactly what happens today
```

The location rule keeps winning where it says something. `CUSTOM` has already
set a name and `BLANK` has deliberately withheld caller ID, and neither may be
overridden by a default. `MAIN` is a rule about the *number*, so a name may
still be applied on top of it. `caller_id_name_actions()` returns `[]` — change
nothing — in every other case.

## Files

| File | What it is |
|---|---|
| `c12_caller_id_name.py` | the resolver and the two cached lookups. Imported by `dialplan_service.py`, and importable alone with no database |
| `tests/test_resolver.py` | 34 assertions, no database, no switch. `python3 tests/test_resolver.py` |
| `apply-c12-caller-id-name.py` | the dist patcher |

`tests/test_resolver.py` runs inside `npm run test:core`.

## The patcher

```
python3 apply-c12-caller-id-name.py                 # --check, the default. Writes nothing.
python3 apply-c12-caller-id-name.py --apply         # backs up in the same step
python3 apply-c12-caller-id-name.py --rollback      # restores, verifying md5
```

It matches two anchors as exact text, each of which must appear **exactly
once**, and refuses the file otherwise. It never works by line number: the live
file on 181 is not the file in any repository.

After writing it runs `python3 -m py_compile` on the result and **puts the
backup back if that fails**.

It does **not** restart `fs-xml-api`. The service is a long-lived Python
process and will not see the new module until somebody restarts it. That
restart is a deploy and needs the owner's approval.

### Rehearsal, 21 September 2026

Against a copy of the live file taken read-only from 181,
md5 `390acb4386a1696ad8fb7ade24bd4449`:

```
--check          md5 unchanged
--apply          md5 -> d73e84e51569b28416e03abb4315d71e, py_compile passed
--apply again    "already patched ... nothing to do"
--rollback       md5 -> 390acb4386a1696ad8fb7ade24bd4449  (the original, exactly)
--rollback again REFUSED, rc 3
```

It was also proved to stack with `../c12-room-operators/`: both applied, both
reversed, and the file came back to the same original md5.

## Before this can be deployed

1. `default-api` migration `20260921100100-c12-manager-and-caller-id-name.js`
   has to have run, or both lookups find no column and every call resolves to
   "none", which is today's behaviour. That is safe but it is also inert.
2. Somebody has to set a name. Until an admin does, this changes nothing at
   all — which is the point.

## The live test an auditor should run after deploy

1. Set a company caller-ID name. Place an outbound call from a person at a
   location with **no** caller-ID rule. The name reaches the carrier leg —
   read it in the `effective_caller_id_name` on the channel, not on the
   receiving handset.
2. **Control:** give that number its own name and place the same call again.
   The number's name is what goes out, and `mcm_caller_id_name_source` reads
   `number` rather than `company`.
3. **Second control:** set a location's rule to `CUSTOM` and call again. The
   location's name is what goes out and the package adds nothing.

Reading it on the receiving handset proves nothing either way. What the person
called sees is decided by their carrier, and in the United States and Canada
the name is not carried with the call at all — it is looked up in the receiving
carrier's CNAM database, which is a separate registration we do not do. The
screens say exactly that.
