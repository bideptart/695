# Queue-failover fix 1 of 3 — voicemail path (CA-Q39 fault 1)

**TESTED. NOT APPLIED. NOT AUTHORIZED.** Host `104.131.68.96`,
`/etc/freeswitch/scripts/callcenter-queue.lua`. Built to the raised bar: fix,
security review, behavioural verification, load/stress (pending/in progress),
apply-ready packaging — separately from the other two CA-Q39 patches, per
instruction, since the three faults have different blast radii.

## The bug

`take_queue_exit()`'s VOICEMAIL branch calls
`session:execute("lua", "save-voicemail.lua")` with a bare filename.
FreeSWITCH's `lua` APPLICATION — a separate sub-interpreter launch, not the
same resolution path as Lua's own `require()` — resolves a bare filename
against mod_lua's own compiled-in default, `/usr/share/freeswitch/scripts/`,
empty inside this host's container. Live, dated error:
`[ERR] mod_lua.cpp:202 cannot open /usr/share/freeswitch/scripts/save-voicemail.lua: No such file or directory`,
then immediate hangup. 53 of CA-Q39's 71 confirmed failed failovers took this
branch.

## The fix mirrors three existing, already-correct siblings

Every OTHER invocation of this exact script — all three from
`dialplan_service.py` (`:3042`, `:4257`, `:5762`, the direct-to-voicemail
paths, which work today) — already uses
`FS_SCRIPTS + "save-voicemail.lua"` where `FS_SCRIPTS = "/etc/freeswitch/scripts/"`.
This is the one outlier: the same script, called from inside
`callcenter-queue.lua`'s own Lua instead of Python-generated dialplan XML,
using a bare name. The fix makes it the fourth correct caller, nothing
invented.

## Security review (asked for explicitly — established, not assumed)

The fix changes *where* the switch looks for the script, not what the script
does once found. Read `save-voicemail.lua` and `voicemail_save()`
(`functions.lua:312`) in full, not just their call sites. Two identifiers
reach a shell command and a file path:

- `accountcode` = `session:getVariable("accountcode")`, set by the dialplan
  from the company's own database UUID (`company_uuid`) — never
  caller-supplied, never portal-editable, never derived from a queue name.
- `uniqueid` = `session:getVariable("uuid")`, FreeSWITCH's own channel UUID —
  internally generated per call, never caller- or tenant-controlled.

`voicemail_dir = base_dir.."storage/voicemail/default/"..accountcode` and the
message file `voicemail_dir.."/msg_"..uniqueid..".wav"` are built from these
two values only. `os.execute("mkdir -p "..voicemail_dir)` shells out without
escaping, but since both inputs are fixed-format, platform-generated UUIDs,
never reachable from tenant data, caller-supplied strings, or anything
portal-writable, **no path-traversal or command-injection vector exists
through this call, with or without this patch.**

**The fact worth carrying forward, volunteered rather than asked for:**
`save-voicemail.lua` is the only Lua caller of `voicemail_save()` anywhere on
this host, but it IS reachable — correctly — via three OTHER dialplan
actions (direct-to-voicemail), so `voicemail_save()` itself is live,
exercised code. Only the QUEUE-FAILOVER caller was broken. This patch does
not fix a broken path on a working function in isolation; it makes a SECOND,
previously-unreachable caller reach an already-battle-tested function. That
said, the orchestrator's framing is the more precise one and is kept here
without softening: this exact CALL SITE, and everything downstream of it in
this exact code path (the queue-failover trigger), has never actually run in
production, because it could never be reached until this fix. The inputs are
safe by construction either way — this paragraph is about exercise history,
not risk.

## Restart

**None.** Confirmed directly, not assumed: `/etc/freeswitch/autoload_configs/lua.conf.xml`
has no `cache-scripts` param (off by default in mod_lua). This file is
re-read from disk on every dialplan invocation. No FreeSWITCH restart needed
or performed by this patch, or by applying it.

## Proven so far (scratch copies only; nothing touched on the live host)

- `patch_voicemail_failover_path.py --check` / `--apply` / re-`--apply`
  (idempotent) / `--rollback --apply` (byte-exact back to the pinned base,
  `22cbfa51c5b2fca6c4a9f906a05c0587`) / stale-base refusal — all exercised.
- `luac -p` on the patched file directly: parses clean.
- **Real behavioural harness against the actual, unmodified `functions.lua`**,
  `tests/voicemail-behavioural.harness.lua` — drives the REAL
  `voicemail_save()` (the function this fix makes reachable, per the
  orchestrator's specific concern about never-run code) with only
  `session`/`freeswitch`/`lunajson`/`config` stubbed as externals, against a
  scratch storage root instead of production storage. **15/15**, checking the
  filesystem directly, not just recorded calls:
  - the mailbox directory is REALLY created on disk by the real
    `os.execute("mkdir -p ...")` (not a directory that does not exist);
  - the message file is REALLY written at the exact computed path (not
    written where nothing later reads);
  - a normal-length (12s, simulated) recording is kept, `is_voicemail=Y`,
    duration recorded correctly;
  - a too-short (0s, simulated) recording correctly is NOT kept — the real
    code's own discard branch, exercised for real;
  - the `vm_max_seconds` clamp (8s input → 30s floor) fires correctly;
  - two different `accountcode`s get two different directories and never
    collide — directly answers the security review's boundary question with
    a real filesystem check, not an assertion.

## Load/stress — orchestrator-approved stage 1 (10 concurrent, 3 cycles) — done

3 cycles against a verified-safe test queue (zero on-duty agents, zero call
history ever, in the "Unified Testing" tenant): no leaked channel across any
cycle (all cleared within ~70s of the ~60s queue timeout each time), no
abort condition triggered, fs-xml-api's fd/conn count rose once on the first
burst then stayed flat across cycles 2 and 3 (a pool, not a per-call leak —
orchestrator's own read, confirmed). This measured today's UNPATCHED
baseline under concurrency, common to all three CA-Q39 patches, since none
were applied to the live file for the run. 50-concurrent stage cancelled by
the orchestrator: the tenant's own per-company channel cap limits real
concurrency to 7 regardless of how many are fired, so a bigger run would
prove nothing further. Full numbers in the session report.

## Ships alongside patch 3 (`queue-failover-hold-no-agent`) — checked, not assumed

Both patches target the same file, same pinned base md5. Verified together
on a fresh pull of the live file, both orders (1-then-3 and 3-then-1):
**byte-identical result regardless of order** (`465d079c...`), both markers
present, combined file parses (`luac -p`). `--accept-md5 <intermediate-md5>`
is now supported on `--check`/`--apply` (not just `--rollback`) specifically
so the second patch in a sequence can chain onto the first's output
deliberately, rather than being refused by the base-md5 gate (which is
otherwise strict by design — this override is explicit, not a weakening of
the anchor-text check).

## Exact apply commands, ready to paste (run in order; each is its own commit point)

```bash
cd /etc/freeswitch/scripts
python3 <path-to>/patch_voicemail_failover_path.py . --apply
# note the resulting md5 from "APPLIED ... -> <md5>" above, then:
python3 <path-to>/patch_hold_no_agent.py . --apply --accept-md5 <that md5>
```

Rollback (reverse order, same `--accept-md5` discipline if both are live):
```bash
python3 <path-to>/patch_hold_no_agent.py . --rollback --apply
python3 <path-to>/patch_voicemail_failover_path.py . --rollback --apply
```
No FreeSWITCH restart at any step — confirmed, not assumed (no `cache-scripts`
in `lua.conf.xml`).
