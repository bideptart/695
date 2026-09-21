# C12 — a room handset rings with its department

**Status: TESTED. Not CONFIRMED, not DEPLOYED.** Nothing here has been
installed on 181. The patcher was rehearsed against a byte-identical copy of
the live file, taken read-only.

> **The deploy order for EVERY C12 package is in one place:**
> `backend-patches/default-api/c12-service-half/README.md`, §10. This package
> is step 6 of it, and it must not go first: the switch reads columns that
> nothing writes until default-api is installed at step 3.

## The question the spec said to answer first: will it actually ring?

Yes — and most of it already does. Read on **181** from
`/opt/fs-xml-api-1.2.5/dialplan_service.py`, 21 September 2026:

| Where | What it does |
|---|---|
| `department_bridge_target`, line 3214 | builds one leg per member **extension** through `person_bridge_legs` |
| `person_bridge_legs`, line 4011 | `user/<ext>_web@<domain>` **plus** `desk_legs` |
| `desk_logins`, line 3943 | selects `sip_devices` on `sip_username = <ext> OR sip_username LIKE <ext>\_p%` |

A room is a `sip_devices` row with `user_uuid` NULL (default-api
`src/lib/sipDeviceLogic.ts:566`) and its SIP login is exactly `<ext>_p<n>`.
That matches `desk_logins`' pattern. So a room's extension placed in
`ring_groups.members[].value` already produces a leg the handset registers.
There are 4 such devices live on 181 today.

## So what is the patch for?

`person_bridge_legs` always puts a `user/<ext>_web@<domain>` leg first. That is
a **person's browser**. A room has no browser and nobody behind it, so that leg
can never be answered.

That is not cosmetic. `desk_legs`' own docstring on this switch records what an
unanswerable `user/` leg does inside a bridge that already has another leg: it
forks the bridge and cuts the fan-out to its first contact. Proved live on this
machine on 19 September 2026 — *alone → all 3 contacts rang, forked → only the
first*.

So the delta is one decision: **does this extension belong to a person?**

* it does — nothing changes, `person_bridge_legs` is called exactly as before
  and the leg string is byte-identical
* it does not, and a handset is registered under it — desk legs only
* neither — the member contributes no leg at all, rather than an empty one
  that would leave a stray separator in the bridge

## Files

| File | What it is |
|---|---|
| `c12_room_members.py` | the decision and its cached lookup |
| `tests/test_room_members.py` | 17 assertions, no database, no switch |
| `apply-c12-room-operators.py` | the dist patcher |

`tests/test_room_members.py` runs inside `npm run test:core`.

## The patcher

```
python3 apply-c12-room-operators.py                # --check, the default
python3 apply-c12-room-operators.py --apply        # backs up in the same step
python3 apply-c12-room-operators.py --rollback     # restores, verifying md5
```

Two exact-text anchors, each of which must appear exactly once; refuses
otherwise. `py_compile` after writing, with the backup put back on failure. It
does **not** restart `fs-xml-api` — that is a deploy.

### Rehearsal, 21 September 2026

Against a read-only copy of the live file
(md5 `390acb4386a1696ad8fb7ade24bd4449`), applied on top of
`../c12-caller-id-name/`:

```
--apply          md5 -> f114084365336386d73a53db394eb7b2, py_compile passed
--apply again    "already patched ... nothing to do"
--rollback       md5 -> d73e84e51569b28416e03abb4315d71e (caller-id-name only)
then the other   md5 -> 390acb4386a1696ad8fb7ade24bd4449 (the original, exactly)
```

## The half that is NOT in this package

The **API** side — letting an admin put a room into a group's member list — is
in the frontend and in `default-api`. The switch-side change above is inert
until a room's extension actually appears in `ring_groups.members`.

Contact-centre queues are a different path again: their membership lives in
MongoDB and is written by `campaign-api`, not by this service. Rooms in a
**contact centre** are not covered by this package and are not claimed.

## The live test an auditor should run after deploy

1. Put a room handset in a department alongside a person. Call the
   department's number. **Both** ring, and the room's handset can answer.
2. **Control:** a department of people only rings exactly as it does today —
   compare the `group_members` channel variable and the bridge string against
   a call placed before the patch.
3. **Second control:** a department whose only member is a room with no handset
   on file falls through to the group's fallback, rather than the caller
   hearing silence.
