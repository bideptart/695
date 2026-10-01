# Queue-failover fix 2 of 3 — DEPARTMENT exit (CA-Q39 fault 2)

**TESTED. NOT APPLIED. NOT AUTHORIZED.** Two files, two halves, **different
restart properties — this is the one needing a restart, and only for half 1.**

- **Half 1**, `patch_department_bridge_endpoint.py` — `/opt/fs-xml-api-1.2.5/dialplan_service.py`.
  Adds one new read-only GET route. **Needs fs-xml-api restarted** to serve it —
  Python doesn't re-read its own routing per request the way mod_lua re-reads
  scripts.
- **Half 2**, `patch_department_exit_lua.py` — `/etc/freeswitch/scripts/callcenter-queue.lua`.
  Calls the new route. **No restart** — same `lua.conf.xml` finding as the
  other two CA-Q39 patches.
- Apply order doesn't matter for safety (proven below), but half 2 has *no
  effect* until half 1 is both applied and the service restarted — until
  then the endpoint 404s and half 2 falls through to today's existing
  "not handled" warning, never worse than now.

## The bug

`take_queue_exit()` only handles VOICEMAIL/EXTENSION/IVR. DEPARTMENT (ring
groups) — a first-class route type everywhere else in this dialplan — falls
through to a warn-and-hangup. 18 of CA-Q39's 71 confirmed failures took this
branch, including all 6 on the day it was found.

## Why a new endpoint, not reimplemented ring-strategy logic in Lua

The correct behaviour already exists: `department_bridge_target()` and
`department_record()` in `dialplan_service.py` handle ring strategies
(ring_all/round_robin/random/linear/longest_idle), member resolution, and
round-robin rotation state — real logic, not a one-liner. Copying it into
Lua would be larger than this entire patch set and would drift from the
source of truth the first time either changes: two implementations of the
same rule is exactly the trap this session's own conventions exist to avoid.
A small, read-only endpoint that calls the existing functions unchanged is
the smaller, more correct fix.

## What half 1 adds

One new GET route, `/internal/department-bridge-target?department=<uuid>&domain=<domain>`,
composed **entirely** from three functions this file already has and
already trusts elsewhere: `domain_to_dbname()`, `company_uuid_for_db()`
(an existing, already-cached helper — confirmed by reading it, already used
for exactly this lookup at its own call site), `department_record()`,
`department_bridge_target()`. No new query, no new business logic —
composition only.

## Security review

**Exposure:** none new. fs-xml-api's listener binds `127.0.0.1` only by
default (`HTTP_LISTEN_ADDR` unset on the live host — confirmed by reading
`/proc/<pid>/environ` and `ss -tlnp` directly: `LISTEN 127.0.0.1:9000`, not
`0.0.0.0`). This route inherits that binding; nothing off-host can reach it.

**Auth:** none added, and a specific finding volunteered rather than found
later — this file's own `curl()` helper (`functions.lua`) attaches a static
Bearer token to every outbound call it makes, a pre-existing secret already
embedded there, not introduced by this patch. `fs-xml-api`'s `do_GET`/`do_POST`
has no authorization check on ANY route today (confirmed by reading both in
full), including the real dialplan-XML protocol itself, which handles far
more sensitive routing than this read-only lookup — so the actual security
boundary this endpoint relies on is the same 127.0.0.1 binding every other
route already depends on. Adding a check here would mean either hardcoding
that same plaintext secret into a second file (propagating an existing
exposure, not fixing it) or inventing a new auth scheme scoped to one route.
Neither is in this patch.

**Can a caller reach a destination the tenant did not configure?** No. The
two inputs are looked up read-only against the same `ring_groups` table a
real inbound call to that group's own DID already reads — this endpoint
cannot make a caller reach a department they could not otherwise be routed
to by dialling that group's number directly.

**Shell-quoting, on the Lua side (half 2):** `curl()` wraps its URL argument
in single quotes for the shell it shells out to. Both interpolated values
(`department`, `domain`) are `urlencode()`'d before reaching it — this
file's own established convention (already used for `strategy`/`caller`/
`skill` in `get_available_agents()`), mirrored here, closing what would
otherwise be a real (if low-probability, since both values are
switch-controlled, not caller-supplied) shell-quoting risk.

**Named scoping decision, not a hidden gap:** the real inbound path's "call
waiting" busy-member exclusion (`on_call_extensions()`, used when a group
has disabled call waiting) is not replicated here — every member is offered
on every failover bridge regardless of current call state. This does not
make anything worse than today's guaranteed hangup on this exit type, and
FreeSWITCH's own multi-leg bridge already tolerates a busy leg among several
dialled together — but it is a real fidelity gap against the ordinary
inbound path, named here rather than silently accepted, and cheap to close
in a follow-up.

## Proven so far

- Full apply ladder (check/apply/idempotent/rollback) on both halves
  independently — `py_compile` for the Python half, `luac -p` for the Lua
  half.
- **Real behavioural check of half 1, against real live data, not a stub**:
  imported a copy of the actual, unmodified `dialplan_service.py` (its
  `__main__` guard prevents the HTTP server starting) and called the exact
  composed chain — `domain_to_dbname` → `company_uuid_for_db` →
  `department_record` → `department_bridge_target` — for a REAL ring group
  in the "Unified Testing" tenant (`group_h`, 2 real members, strategy
  `longest_idle`). Result: `user/1000_web@...|user/9787_web@...`, correctly
  pipe-joined (not comma) matching `longest_idle`'s own documented
  non-simultaneous behaviour — proof this isn't just parsing correctly, it's
  computing the right answer for a real strategy value. Control: an unknown
  group UUID returns `None`, not a fabricated target, asserted and passed.
- **Order-independence proven across all THREE CA-Q39 patches together**,
  not just this pair: applied in all three possible orderings on a fresh
  pull of the live file (`1→3→Department`, `3→Department→1`,
  `Department→1→3`) — byte-identical result every time, all three markers
  present, combined file parses. This is the strongest confirmation
  available that none of the three patches' anchors overlap, in any
  combination.

## Restart, precisely

Half 1 (Python): **yes**, `pm2 restart fs-xml-api`. Half 2 (Lua): **no**,
same `lua.conf.xml` finding (no `cache-scripts`) as the other two patches.
Half 2 is safe to apply before half 1 — it will simply have no effect
(endpoint 404s, falls through to the unhandled-type warning) until half 1
lands and the service restarts.
