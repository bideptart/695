# C13 · Open and closed as two routing configurations

**Status: TESTED. Nothing applied to 181. No call placed. Deploy is not approved.**

## What already exists, counted before anything was built

All figures read read-only from **181** on 21 September 2026
(`mycountrymobile_db` and the Mongo `queues` collection).

| | Count | |
|---|---|---|
| Live numbers (`did_numbers`) | 47 | all 47 carry `forward_call_actions` |
| …with `condition.operational_hours` | 46 | **every one of them `type: "24_hours"`** |
| …with a `closed_hour_action` on those hours | 9 | |
| …with a `call_handling.closed_hours` block | **0** | this is the block `dialplan_service.py:5420` reads |
| Ring groups, across 83 tenant databases | 43 | |
| …with their own hours | **0** | ring groups have no hours concept at all today |
| …with any closed-hours destination | **0** | |
| Call queues (Mongo) | 193 | |
| …with an hours `type` set | 44 | |
| …with `closed_hour_action.enabled` true | **8** | |
| …with a `routing_options` field | **0** | positive control: 190 have `settings.ring_strategy`; invented key 0 |
| Offices (`sites`) | 98 | 98 of 98 carry a `timezone` |
| …with an office policy row | **0** | |
| Tenants with company `operational_hours` | 29 of 83 | `company_holidays` 21, legacy `site_hours` **2** |

So: three editors already speak "closed hours", in **three different
vocabularies** — departments have `closed_hour_action` only, queues have
`closed_hour_action` **and** `holidays_action`, offices have neither, only a
weekly `site_hours` block with no destination at all. And almost nobody uses
any of it.

**This does not build a parallel system.** It adds one symmetrical field,
`routing_options`, stored where each object already lives, and leaves every
existing key exactly where it is.

## The data shape

```json
"routing_options": {
  "open":   { "first_action": "MENU|RING_OPERATORS",
              "menu":     { "type": "IVR", "value": "<uuid>", "label": "…" },
              "operators": ["101", "102"],
              "ring_strategy": "ring_all",
              "fallback": { "type": "VOICEMAIL", "value": "900", "label": "…" } },
  "closed": { … the same five fields, independently … },
  "holidays_follow": "closed"
}
```

Stored, per object type, **where that object already lives**:

| Object | Where |
|---|---|
| Office | `site_policy_sections`, section `operational_hours`, root key `routing_options` |
| Department (ring group) | `<tenant>.ring_groups.forward_call_actions.routing_options` |
| Contact centre (call queue) | Mongo `queues.settings.routing_options` |

**Backward compatible by construction.** `read_routing_options()` returns
`None` for anything absent, empty or malformed, and every caller reads `None`
as "route this call exactly as the platform does today". An object with an open
configuration but no closed one still resolves `closed` — it just gets no
configuration, and nothing changes for it.

## What is in this package

| File | |
|---|---|
| `routing_options.py` | the resolver, installed beside the dialplan |
| `test_routing_options.py` | 17 cases, run against the **real** `business_hours_state` lifted out of the live dialplan with `ast` |
| `patch_routing_options.py` | the generator edit, six anchors, `--check` by default |
| `test_generator_routing_options.py` | **72 cases**, running the real `build_inbound_dialplan` before and after |

## The generator edit

One decision, placed above every terminal route-type branch, so all five route
types a number can carry — EXTENSION, DEPARTMENT, QUEUE, IVR, PHONE — are
governed by one rule instead of five copies of it. It finds the object the call
is heading into (a group from `ring_groups`, a queue from Mongo, or the office
that owns the number), judges `open` or `closed` with `business_hours_state`,
takes the matching half of `routing_options`, and rewrites `route_type` /
`route_value` the same way every other reroute in this file already does.

A configuration that rings several operators routes to a new `OPERATORS` branch
which reuses `department_bridge_target`, so the ring strategy, the desk phones
and the browser phones behave exactly as a Group's do.

**A fallback is never silence.** When the configuration in force names no
fallback, the caller lands in that object's own mailbox — the group's
extension, the queue's extension, or the extension the number points at.

It logs one line per decision:
`routing-config resolved object=<type>:<id> state=open|closed reason=hours|holiday`,
and a second naming the destination when the route is actually rewritten.

**AI-routed numbers are not covered** — the `AI` branch returns above this
decision. That is 1 of the 47 live numbers.

### A number with no destination, from the C7 lane's evidence

C7 establishes that after a person is removed the number keeps everything
except the one slot that named them, and that **an empty slot and a missing
record end at the same place**: the router returns `NOT_FOUND_TPL` and
`/etc/freeswitch/dialplan/public.xml:14-23` on 181 answers, waits 500 ms, plays
*"your call cannot be completed as dialed"* and hangs up with
`UNALLOCATED_NUMBER`. VERIFIED by reading that file on 181. C7 declined to give
those numbers a destination because `sites` has no destination column — which
is true, and is exactly what `routing_options` now adds.

The spec's rule is that every callable thing has a fallback, and the main line
**is** the office's routing configuration. So a number whose destination is
empty or whose record is gone resolves, in this order:

1. **its own office's** `routing_options`, open or closed by that office's hours;
2. failing that, the **company's default office's**;
3. failing both, **exactly today's behaviour** — the same warning, the same
   `NOT_FOUND_TPL`, the same recorded announcement.

One line is logged either way:
`unowned-number fallback did=<x> resolved=office:<id>|default-office:<id>|none`.

The default-office flag is read **defensively**. Another lane
(`build/c12-structure-setups-20260921`) is adding it to `sites`, so the column
name is looked up in `information_schema` from a short candidate list
(`is_default_office`, `default_office`, `is_default`) and a column that is not
there yet means "no default office", not an error. A database that cannot be
read at all also answers "no default office". Both are tested.

### Verified on 215, against a byte-identical copy of 181's file

```
python3 test_generator_routing_options.py <clean copy of dialplan_service.py>
  72 passed, 0 failed
```

The test imports `dialplan_service.py` **itself**, with a stub layer in place of
the database, and calls `build_inbound_dialplan`. Two things are asserted:

* **the regression control, and it is the one that protects live calls** — with
  no `routing_options` saved, the XML from the patched generator is
  **byte-for-byte identical** to the XML from the unpatched one, for all five
  route types. Both runs use the same stubs, so this comparison is valid
  whatever the stubs do.
* with a configuration saved, the destination outside the hours differs from
  the destination inside them, a holiday at midday produces the closed one, the
  configured operators are rung when closed, the configured menu plays when
  open, and exactly one decision line is logged each time.

Patcher lifecycle, all exercised:

```
python3 patch_routing_options.py <copy>              # CHECK OK, writes nothing, 6 anchors
python3 patch_routing_options.py <copy> --apply      # APPLIED, backup + module installed
python3 patch_routing_options.py <copy> --apply      # ALREADY APPLIED, md5 unchanged
python3 patch_routing_options.py <copy> --rollback   # md5 back to 390acb43…, module removed
python3 patch_routing_options.py <a junk file>       # ABORT: not the dialplan this patch was written for
```

**It stacks with `c4-office-hours-resolved` in either order**, and both orders
produce the same final md5 `42a97a96323b6b45add5a73aa38eb697`; rolling both back
returns the file to `390acb4386a1696ad8fb7ade24bd4449`.

The module deliberately holds **no clock of its own**. `business_hours_state`
in `dialplan_service.py` already owns every hours rule — holidays beating the
timetable and beating 24 hours, split periods, overnight ranges, and the rule
that carries the weight, that anything uncertain answers "unknown" and never
diverts — so that function is passed in. `src/lib/routing-options.ts` mirrors
the same rules for the screen's preview, and `tests/routing-options-test.cjs`
(66 cases, in the core gate) is what keeps the two from drifting.

```
python3 test_routing_options.py /opt/fs-xml-api-1.2.5/dialplan_service.py
  17 passed, 0 failed
```

Controls in that run: an object with no routing options gets no configuration;
an empty closed half gets no configuration; no hours set resolves **open**; a
weekly schedule with no clock resolves open; a clock that throws leaves the
call open.

## What is NOT in this package, and must not be assumed

**There is no patch wiring `routing_options` into `build_inbound_dialplan`
yet.** The resolver and its test are here; the edit that makes the QUEUE,
DEPARTMENT and office branches consult it is not written. That edit touches
five route-type branches and must be built and tested the same way
`c4-office-hours-resolved` was — anchored, reversible, with a control call that
does not divert. Saying "C13 is done on the switch" today would be false.

The office half of the storage needs
`backend-patches/default-api/c13-routing-options/` applied first, because the
office API refuses the key outright until then.

## The live test, and its control

**Two real calls, and they have not been placed.**

1. On one contact centre, set the **open** configuration to ring two operators
   and the **closed** configuration to a different destination — say an
   out-of-hours menu. Set a weekly schedule that is open now.
2. **Call inside the hours.** Expect
   `routing-config resolved object=contact_centre:<id> state=open reason=hours`
   and the operators ringing.
3. **Call outside the hours** (or set the schedule to be shut and call again).
   Expect `state=closed reason=hours` and the **menu**, not the operators.
4. **The control that matters:** a second contact centre with **no**
   `routing_options` at all, called at the same two times. Both calls must
   reach the **same** destination they reach today, and no
   `routing-config resolved … configured=true` line may appear for it.
5. **The holiday control:** add today to the object's holiday list and call
   during the open hours. Expect `state=closed reason=holiday`.
6. CDR rows for every call above.

*Today's baseline, so the difference is measurable:* both the inside-hours and
outside-hours calls take the same path, and the hours branch has never executed
at all — `operational-hours policy resolved` is 0 over 282,749 journal lines on
181, against `voicemail light answered` 130,018 in the same journal.
