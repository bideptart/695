"""socket-api dist/src/index.js - stamp identity on EVERY channel-killing event.

V2. The independent security audit of 21 Sep 2026 confirmed the finding and
bounced V1 as OPEN. This revision answers D-A1, D-A2, D-A3, D-A4 and D-A6.
V1 (MCM_HANGUP_TENANT_V1) is superseded; the apply script's `--rollback`
accepts a V1 manifest so a box carrying V1 can be reversed with this script.

Chained AFTER e09 (the monitor-scope edit). Live on 104.194.8.181
(`mcm-api-new`, hostname `reliablesite`) at /var/www/prod/socket-api/dist/src/index.js.

THE BYTES. The replica the guard package pinned (md5 89a61bd6…, 99,729 bytes)
is not what is running: another lane applied a conference-control patch at
2026-09-21 14:03:35 UTC and left `index.js.bak-confctl-20260921-140335`, whose
size is exactly those 99,729 bytes. Running now, re-hashed at the start of this
revision: md5 93518945669af4363c6c261adae54400, 100,560 bytes, mtime 14:03:35 -
unchanged since. A byte copy is in live-bytes/20260921-1403/. Both anchors
occur EXACTLY ONCE in BOTH copies, so both chain bases are pinned.

THE FINDING, re-derived, with controls (21 Sep 2026):

  call-hangup          2      call-monitor         3   <- control, guarded beside it
  rescue               2      ensureVerifiedUser   4   <- control
  remove-call-conf     2      MCM_VERIFIED_TENANT_V1 4 <- control
  zzqq_not_in_this_bundle 0                            <- negative control

`call-hangup` is one of NINE events in a shared loop. The tenant stamp sits
inside `if (event === "call-hangup" && data.rescue) {` - and `rescue` is a
field the BROWSER sets. Counted in this repository's own frontend, FIVE of the
product's SIX hang-up buttons send no `rescue` at all:

  src/pages/monitoring/all-calls/index.tsx:322        {data:{call_uuid}}       no rescue
  src/pages/monitoring/all-users/index.tsx:249        {data:{call_uuid}}       no rescue
  src/pages/monitoring/department/index.tsx:158       {data:{call_uuid}}       no rescue
  src/pages/monitoring/call-queue/index.tsx:258       {data:{call_uuid}}       no rescue
  src/pages/dashboard/live-dashboard/index.tsx:412    {data:{call_uuid}}       no rescue
  src/pages/auto-dialer/campaign/campagin-summary/index.tsx:1295  rescue:true  the only one

WHAT V1 GOT WRONG, and what V2 does about it.

  D-A5  `remove-call-conf` is in the SAME nine-event loop, gets no stamp at
        all, and lands on `CallController.removeCallToConf`, which issues
        `uuid_kill` on a browser-supplied `uniqueId`. V1 never touched it.
        V2 stamps it exactly like `call-hangup`. Its only emitter is
        src/components/dialpad/components/dialpad-conference-members-list.tsx:118,
        which sends `{confId, uniqueId, fsServer, type}` - so `confId` is
        already there for esl-manager to resolve the member list with.

  D-A1  `hangupUuid` kills `[t, a, i]` where `i = e.b_leg_uuid || e.bLegUuid ||
        ge(a, r)`. The first two are BROWSER fields. V2 DELETES both before
        stamping, so the partner leg can only ever be the one the server
        derives itself. Measured: no emitter in this repository sends either
        key in a hang-up payload - the five monitoring screens read
        `call.b_leg_uuid` off the board and send its VALUE in `call_uuid`,
        which is a different thing. (esl-manager is fixed independently in
        e15: deleting a field here is defence in depth, not the fix.)

  D-A2  A browser-sent `allowed_queue_uuids` is DELETED before the minted one
        is written, the way the monitor handler four lines away already does
        `delete data.endpoint_override`.

  D-A3  `data.extension` is now stamped too. V1 stamped `requested_extension`
        and `supervisor_extension` but not `extension`, which was e15's third
        own-leg fallback, so a browser could name its own extension and win
        "own leg" when the token had none.

  D-A4  `data.tenant_proof` is DELETED for every one of the nine events and
        written back only on the two this edit stamps, and only when the token
        really produced a domain and an extension. A browser therefore cannot
        forge it on any path through this loop, and e15 can tell a
        SERVER-STAMPED tenant from a browser-sent one.

  D-A6  A refusal is no longer silent. `SocketController.mcmRefuseHangup`
        answers through socket.io's acknowledgement callback when the client
        supplied one, and otherwise emits `call-hangup-refused` to the
        requesting socket with a plain-English reason. The six emitters do not
        listen for it yet - that is a UI follow-up, listed in ../README.md -
        so `HANGUP_IDENTITY_ENFORCE=enforce` stays BLOCKED until they do.

THE STAMP IS UNCONDITIONAL. THE REFUSAL IS NOT. `HANGUP_IDENTITY_ENFORCE`,
default report, ships unset; anything but the exact word `enforce` writes one
`would-refuse` line and lets the request through. Additive fields only: no
field any consumer reads is dropped or renamed, and the existing rescue branch
is left exactly as it is so the `rescue-action` log line keeps being written.

WHAT THIS FILE IS. A webpack bundle whose modules are eval()-wrapped string
literals: newlines are the two characters backslash-n and quotes are
backslash-quote. Every inserted line therefore contains NO double quote and NO
newline, so it needs no escaping and cannot corrupt the enclosing string.
"""

MARKER = "MCM_HANGUP_TENANT_V2"
SUPERSEDES = ["MCM_HANGUP_TENANT_V1"]

# ---------------------------------------------------------------- anchor A1
# The shared loop's handler. `socket.on(event, async (_event) => {` alone
# occurs FIVE times in this bundle - the transcript loop, the cache loop, the
# presence loop and a no-op loop all look the same - so the anchor carries the
# tail of THIS loop's event array with it. Asserted as exactly one below.
OLD_LOOP = (
    '\\"call-transfer\\",\\n        ]) {\\n'
    '            // console.log(\\n'
    '            //   \\"event [\\" + event + \\"] sending event from socketId [\\" + socket.id + \\"]\\"\\n'
    '            // );\\n'
    '            socket.on(event, async (_event) => {'
)
NEW_LOOP = OLD_LOOP.replace(
    "socket.on(event, async (_event) => {",
    "/*" + MARKER + " -- _ack is socket.io's acknowledgement callback, undefined unless"
    " the client sent one. A refusal answers through it, or emits call-hangup-refused.*/ "
    "socket.on(event, async (_event, _ack) => {",
)

# ---------------------------------------------------------------- anchor A2
# Exactly once after e09, and once in the pristine bundle.
OLD_HELPER = "static async ensureVerifiedUser(socket) {"
NEW_HELPER = (
    "/*" + MARKER + "*/ "
    "static mcmRefuseHangup(socket, ack, event, data, status, reason) { try { "
    "const out = { status: status, ok: false, event: event, error: reason, "
    "target_uuid: (data && (data.uuid || data.call_uuid || data.uniqueId || data.sipCallId)) || '' }; "
    "if (typeof ack === 'function') { ack(out); return; } "
    "if (socket && typeof socket.emit === 'function') { socket.emit('call-hangup-refused', out); } "
    "} catch (e) { } } "
    + OLD_HELPER
)

# ---------------------------------------------------------------- anchor A3
OLD_RESCUE = '                    if (event === \\"call-hangup\\" && data.rescue) {'

STAMP = (
    "                    /*" + MARKER + " -- identity for every event that can kill a channel."
    " tenant_proof is stripped from ALL nine events and written back only from a verified token,"
    " so esl-manager can tell a server stamp from a browser claim. Browser-named second uuids and"
    " a browser-named reach are deleted. The stamp is unconditional; only"
    " HANGUP_IDENTITY_ENFORCE=enforce refuses, and it ships unset."
    " See edits/e14_socket_hangup_identity.py.*/\\n"
    "                    delete data.tenant_proof;\\n"
    "                    if (event === 'call-hangup' || event === 'remove-call-conf') {\\n"
    "                        await SocketController.ensureVerifiedUser(socket);\\n"
    "                        const mcmU = (socket && socket.user) || {};\\n"
    "                        const mcmDomain = String(mcmU.domain || '').trim();\\n"
    "                        const mcmExt = String(mcmU.extension || '').trim();\\n"
    "                        const mcmBy = mcmU.uuid || mcmU.user_uuid || mcmU.userUuid || '';\\n"
    "                        delete data.allowed_queue_uuids;\\n"
    "                        delete data.b_leg_uuid;\\n"
    "                        delete data.bLegUuid;\\n"
    "                        data.domain = mcmDomain;\\n"
    "                        data.requested_by = mcmBy;\\n"
    "                        data.requested_extension = mcmExt;\\n"
    "                        data.supervisor_extension = mcmExt;\\n"
    "                        data.extension = mcmExt;\\n"
    "                        try { if (typeof SocketController.mcmMonitorScopeNow === 'function') { "
    "const mcmScope = await SocketController.mcmMonitorScopeNow(socket); "
    "data.allowed_queue_uuids = (mcmScope && mcmScope.may_monitor === true) ? mcmScope.queue_uuids : []; } } "
    "catch (mcmErr) { }\\n"
    "                        const mcmEnforce = String(process.env.HANGUP_IDENTITY_ENFORCE || '').trim() === 'enforce';\\n"
    "                        if (mcmDomain && mcmExt) { data.tenant_proof = 'socket-api'; }\\n"
    "                        else {\\n"
    "                            console.warn(JSON.stringify({ kind: 'hangup-identity', "
    "decision: mcmEnforce ? 'refused' : 'would-refuse', reason: 'no-verified-tenant', event: event, "
    "requested_by: mcmBy, target_uuid: data.uuid || data.call_uuid || data.uniqueId || data.sipCallId || '', "
    "domain: mcmDomain, at: new Date().toISOString() }));\\n"
    "                            if (mcmEnforce) { SocketController.mcmRefuseHangup(socket, _ack, event, data, 401, "
    "'Sign in again to end a call.'); return; }\\n"
    "                        }\\n"
    "                    }\\n"
)

NEW_RESCUE = STAMP + OLD_RESCUE

SPEC = {
    "marker": MARKER,
    "rollback_markers": SUPERSEDES,
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    # Informational. The live file moved on 21 Sep 14:03; require_md5 is what refuses.
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. This edit stacks on e09 and on nothing else that was tested.
    # A file already carrying V1 has a different md5 and is refused: roll V1 back first.
    "require_md5": [
        "0e459ea4ae44475f49eb96a4097a865e",
        "e6dcc4523dacedfab6aab3063d1230c7",
        "847ff134946f722dd0fe654d6c74775f",
        "9c51d65f8c1a069f77b582296761311f",
        "0d8e62c457968097fc592bc396e14159",
    ],
    "require_md5_notes": {
        "9c51d65f8c1a069f77b582296761311f":
            "the 22 Sep 11:40 live bytes with e09 applied",
        "0d8e62c457968097fc592bc396e14159":
            "the SAME bytes redacted, with e09 applied",
        "0e459ea4ae44475f49eb96a4097a865e": "the 21 Sep 14:03 live bytes with e09 applied",
        "e6dcc4523dacedfab6aab3063d1230c7":
            "the SAME bytes with the 259-byte secret redacted - the replica in this repository. See docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md",
        "847ff134946f722dd0fe654d6c74775f": "the 15 Sep pinned replica with e09 applied",
    },
    "anchors": [
        (OLD_LOOP, 1),
        (OLD_RESCUE, 1),
        (OLD_HELPER, 1),
        # The second event this edit now stamps must really be in that loop.
        ('\\"remove-call-conf\\",', 1),
        # e09 must already be on the file: this edit calls mcmMonitorScopeNow.
        ("MCM_C2_SOCKET_MONITOR_V1", 4),
        ("mcmMonitorScopeNow", 2),
        # Positive controls, in the same file, that the search can see presence.
        ("ensureVerifiedUser", 4),
        ("MCM_VERIFIED_TENANT_V1", 4),
        ("eslPublishConfernceEvents", 3),
        # V1 must not be on the bundle: two generations of the same stamp would
        # both run and the second would re-delete tenant_proof after the first
        # wrote it. Zero here is meaningful because every row above is positive.
        ("MCM_HANGUP_TENANT_V1", 0),
        # Negative control.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("the nine-event loop takes socket.io's ack callback", OLD_LOOP, NEW_LOOP, 1),
        ("mcmRefuseHangup beside ensureVerifiedUser", OLD_HELPER, NEW_HELPER, 1),
        ("stamp identity on call-hangup and remove-call-conf", OLD_RESCUE, NEW_RESCUE, 1),
    ],
    "install": [],
    "guard_keys": [],
}
