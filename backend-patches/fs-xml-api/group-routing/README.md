# Group (DEPARTMENT) call routing — switch patch

## The fault

Point a number at a Group ("Forward to Group") and call it: the caller hears the
switch's busy treatment and is hung up on. The call never reaches anybody.

`dialplan_service.py` has branches for `VOICEMAIL`, `EXTENSION`, `PHONE`,
`QUEUE`, `IVR` and `HANGUP`. There has never been one for `DEPARTMENT`, so the
call fell through to:

    log("warn", "unhandled route type", ...)
    return NOT_FOUND_TPL

`NOT_FOUND_TPL` is `<result status="not found"/>`. FreeSWITCH, handed no
dialplan, applies its own busy treatment. That is the whole bug — the Groups
screen has always been able to save a number to a group, and the switch has
never known what one is.

The web app already knew: `src/pages/admin-settings/numbers/by-line/index.tsx`
carries `NOT_CARRIED_OUT = ['DEPARTMENT', 'AI']` and warns on the screen.
**Once this patch is live, take `DEPARTMENT` off that list**, or the banner
starts lying in the other direction.

## What the patch adds

`department_record()` reads `<tenant_db>.ring_groups` — the table the Groups
screen writes — and `department_bridge_target()` turns it into a bridge:

| From the group record          | Used for                                        |
|--------------------------------|-------------------------------------------------|
| `members[].value`              | the member's EXTENSION (not their uuid)          |
| `call_handling.timeout`        | how long to ring before giving up                |
| `call_handling.failover`       | where an unanswered caller goes                  |
| `ring_strategy`                | `ring_all` → all at once, anything else → in turn|

Every member is rung on both their browser phone and their desk phone, which is
what a single extension already does.

Deliberate limits, so nothing is claimed that is not built:

- `longest_idle` / `round_robin` / `random` all ring members **in turn**. Real
  idle-time tracking needs a queue behind it; sequential is the closest this
  switch gets, and it is honest about ringing everybody eventually.
- Only `VOICEMAIL` / `EXTENSION` / `HANGUP` failovers are emitted — the three
  `person_after_ring_actions` can actually build. An `IVR` failover is dropped
  rather than emitted as a dead action.
- A group nobody is in still lands the caller on the failover (or a clean
  hangup) and logs `call_blocked=group-empty`. It never returns to the busy
  treatment this patch exists to remove.

## Applying it

    /root/mcm-patches-20260905/group-routing/apply-group-routing.sh

It refuses to run unless the live file is still md5 `c20dc4fed91f7c7051427d28d662e04d`,
backs up what it replaces, and prints the rollback command.

## Tests

    python3 test_dept.py  dialplan_service.patched.py   # 14 checks, record parsing
    python3 test_e2e.py   dialplan_service.patched.py   # 12 checks, generated XML

Both run offline with the database stubbed. `test_dept.py` uses the real
`ring_groups` row for "Test Group" (ext 8392, tenant `mcm_1787400463485`).
The control is in `test_e2e.py`'s sibling `control.py` pattern: the same input
through the unpatched file returns `<result status="not found"/>`.

## The OTHER half — found, and also patched

The routing was not reaching the database either, and the reason is not the save
path. `DidController.unassignDidNumber()` clears **two** things together:

    await DIDNumber.update({ user_uuid: null, forward_call_actions: null }, ...)

Those are different things. `user_uuid` is whose caller ID the number is;
`forward_call_actions` is where an incoming call to it goes. A number can be
routed to a Group, a Queue or an IVR with no user assigned at all — that is the
ordinary case for a main line. So unassigning (or re-assigning, which unassigns
first) silently deletes call handling somebody configured.

That is what happened to `+16059713935`: the routing was set to the Group, the
number was later unassigned, and `forward_call_actions` went to NULL at
2026-09-05 07:20:24 — while the Numbers screen still showed "Department / Test
Group" from the page state it had already loaded.

Fix staged as `patch_keep_forwarding_on_unassign.py` (also in
`backend-patches/default-api/`). It removes `forward_call_actions: null` from
the unassign block only. `release()` clears the routing further down and that
one is correct — releasing a number really does give it up — so the patch
asserts it is unchanged.

**Both patches are needed.** Either alone leaves the call failing: the switch
one teaches it what a Group is, the API one stops the routing being erased
before the switch ever sees it.

## Previously open, now answered

Across all 34 production DIDs the routing breaks down as 18 `EXTENSION`,
7 `QUEUE`, 9 with **no routing at all**, and **zero** `DEPARTMENT`. The number
reported in this bug (`+16059713935`, tenant `mcm_1787400463485`) was updated
2026-09-05 07:20 and has `forward_call_actions` = **NULL**.

So the saved routing never reached the database either. This patch fixes the
switch; it does not fix that. Reproduce the save with a browser and watch what
`POST /api/did/call-forwarding` sends before assuming which side drops it.
