# C13 · let an office policy carry `routing_options`

**Status: TESTED. Not applied to 181. Deploy is not approved.**

`OFFICE_POLICY_CONTRACTS.operational_hours` in
`/var/www/prod/default-api/dist/services/policyRegistry.js` on **181**
(md5 `58ffc7c95e8f3e2951043565ec2ac7a5`) lists the complete set of root keys the
office API accepts:

```js
operational_hours: contract("operational_hours", ["business_hours"],
  ["type", "value", "holidays", "closed_hour_action"]),
```

`routing_options` is not on it, so an office cannot be given an open and a
closed configuration at all — the save is refused **400** before the
transaction opens. This package adds that one string.

## What it does not widen

`regional` stays refused, so the location record remains the only owner of the
office clock (see `backend-patches/switch/c4-office-hours-resolved`, which is
the half that joins the two). The private voicemail keys stay refused. The
generic JSON shape guard — depth, size, prototype keys — still runs over the
new key.

**There is deliberately no strict server-side schema for `routing_options`.**
Both readers (`src/lib/routing-options.ts` and
`backend-patches/switch/c13-open-closed-routing/routing_options.py`) are
tolerant by design: anything malformed resolves to "no configuration", which is
today's behaviour. A strict schema here would refuse saves without making a
single call safer.

## Verified on 215 against a byte-identical copy of the live file

```
node patch-dist-routing-options.cjs <copy>              # CHECK OK, writes nothing
node patch-dist-routing-options.cjs <copy> --apply      # APPLIED, backup in the same step
node patch-dist-routing-options.cjs <copy> --apply      # ALREADY APPLIED, md5 unchanged
node patch-dist-routing-options.cjs <copy> --rollback   # md5 back to 58ffc7c9…, marker absent
node patch-dist-routing-options.cjs <a foreign file>    # ABORT: not the policy registry this patch was written for
node test-routing-options-contract.cjs <copy>           # 12 passed, 0 failed
```

The test loads the **real** registry before and after and calls
`validateOfficePolicySettings`. Its BEFORE run proves the refusal rather than
asserting it, and five controls in both runs confirm nothing else moved.

## Provenance, and why there is no git bundle

`src/services/policyRegistry.ts` **does not exist** in the default-api checkout
at `/home/ucaas/UCAAS/mcm-repos/default-api` — not in its working tree and not
in its git history. The office-policy service source is not in that repo at
all. The only source copy on 215 is the one a previous lane shipped into this
frontend repo at
`backend-patches/central-office-policy/default-api/src/services/policyRegistry.ts`,
and `policyRegistry.ts.patch` is a diff against that. This is the same class of
problem as section 6 §10.9, and the owner's developer should be told about it
before anyone tries to rebuild default-api from source.

## Deploying, and rolling back

**This goes on LAST**, after both switch patches. It adds
`capabilities.routing_options: true` to the office catalogue, which is what tells
the three editors the field is really read. Setting it before the switch reads it
turns three honest read-only previews into three inert controls.

```
# on 181, as root, after the owner approves, and AFTER the two switch patches
node patch-dist-routing-options.cjs /var/www/prod/default-api/dist/services/policyRegistry.js
node patch-dist-routing-options.cjs /var/www/prod/default-api/dist/services/policyRegistry.js --apply
pm2 restart default-api
```

Rollback: the same command with `--rollback`, then `pm2 restart default-api`.

**What it actually verifies.** Before restoring, it checks the **backup's own
md5** against the pinned known-good set (`58ffc7c95e8f3e2951043565ec2ac7a5`) and
refuses if it is not one of them, so a backup that is itself wrong or already
patched is caught rather than copied back. After restoring, it checks the file
matches that backup byte for byte, that its md5 is a known-good one, that the
marker is gone, and that it parses. It does **not** prove the restored file is
what this host ran before anybody touched it; the apply-time md5 guard, which
refuses an unrecognised target with exit 3, is what makes the pinned set mean
something.

## The live test, and its control

1. `POST /api/site/policy/save/<site_uuid>` with
   `{"section":"operational_hours","version":<current>,"settings":{ …schedule…,
   "routing_options": {"open":{…},"closed":{…}}}}`.
   Expect 200 and a surviving row.
2. **Control:** the same call with `"regional": {"timezone": …}` added must
   still be refused 400, naming `regional`. If it is accepted, the patch went
   too wide.
3. **Control:** a save of the schedule alone, with no `routing_options`, must
   behave exactly as it does today.


## The capability flag

`officePolicySectionCatalog()` gains a `capabilities` object, served by the
existing `POST /api/site/policy/catalog`. No new route.

```js
capabilities: { routing_options: allowed_root_keys.indexOf("routing_options") >= 0 }
```

It is **derived** from `allowed_root_keys`, deliberately: it cannot advertise a
field the validator would refuse, and there is no way for it to report `true`
without the key actually being on the contract. An unpatched server has no
`capabilities` key at all, and every reader treats absent as `false`
(`src/lib/routing-capability.ts`).
