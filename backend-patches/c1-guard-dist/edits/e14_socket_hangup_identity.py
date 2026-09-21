"""socket-api dist/src/index.js - stamp the tenant on EVERY call-hangup, not only a rescue.

Chained AFTER e09 (MCM_C2_SOCKET_MONITOR_V1). Live on 104.194.8.181
(`mcm-api-new`, hostname `reliablesite`) at /var/www/prod/socket-api/dist/src/index.js.

THE BYTES MOVED UNDER THIS LANE. The replica the guard package pinned
(md5 89a61bd6334946c2bb7cf56c67535df0, 99,729 bytes) is no longer what is
running: another lane applied a conference-control patch at 2026-09-21 14:03:35
UTC and left its own backup, `index.js.bak-confctl-20260921-140335`, whose size
is exactly the 99,729 bytes of the pinned replica. The running file is now
md5 93518945669af4363c6c261adae54400, 100,560 bytes, and a byte copy of it is
in live-bytes/20260921-1403/. Both anchors below occur EXACTLY ONCE in BOTH
copies, so this edit is pinned to either chain base (see `require_md5`).

THE FINDING, re-derived from the running bytes on 21 Sep 2026, with controls.

  call-hangup          2   (the event name in the loop, and the rescue branch)
  rescue               2
  call-monitor         3   <- positive control, the guarded handler beside it
  ensureVerifiedUser   4   <- positive control, the re-verification helper
  allowed_queue_uuids  0   <- the reach field, absent before e09
  zzqqnothing          0   <- negative control, the search can see an absence

`call-hangup` is one of NINE events in a shared loop. The tenant stamp sits
inside `if (event === "call-hangup" && data.rescue) {` - and `rescue` is a
field the BROWSER sets. So the tenant proof is opt-in by the caller. Unlike
`call-monitor` beside it, the loop never calls `ensureVerifiedUser` and never
refuses a blank tenant.

WHAT MAKES THIS MORE THAN A READING. Counted in this repository's own frontend
on the same day, the product has SIX hang-up buttons and FIVE of them send no
`rescue` at all:

  src/pages/monitoring/all-calls/index.tsx:322        {data:{call_uuid}}        no rescue
  src/pages/monitoring/all-users/index.tsx:249        {data:{call_uuid}}        no rescue
  src/pages/monitoring/department/index.tsx:158       {data:{call_uuid}}        no rescue
  src/pages/monitoring/call-queue/index.tsx:258       {data:{call_uuid}}        no rescue
  src/pages/dashboard/live-dashboard/index.tsx:412    {data:{call_uuid}}        no rescue
  src/pages/auto-dialer/campaign/campagin-summary/index.tsx:1295  rescue:true   the only one

So the stamp is not merely bypassable; it is absent from five of the six
places the product itself ends somebody's call.

THE EDIT, and why it cannot take the hang-up button down.

  1. The loop's handler gains a second parameter, `_ack`. socket.io passes the
     client's acknowledgement callback there when the client sent one. None of
     the six emitters above sends one today, so today it is always undefined
     and every guarded branch tests `typeof _ack === 'function'` first. It is
     there so that the refusing mode can say WHY instead of the button
     appearing to do nothing.

  2. Every `call-hangup` - rescue or not - re-verifies and stamps
     `domain`, `requested_by`, `requested_extension` and `supervisor_extension`
     from the token, OVERWRITING anything the browser sent, and attaches
     `allowed_queue_uuids` from e09's minted reach when that helper is present.
     ADDITIVE ONLY: no field any consumer reads is dropped or renamed, and the
     existing rescue branch below is left exactly as it is, so the
     `rescue-action` log line keeps being written.

  3. The stamp is UNCONDITIONAL. The REFUSAL is not. `HANGUP_IDENTITY_ENFORCE`,
     default report, the pattern e09 and e10 already use: anything but the
     exact word `enforce` writes one `would-refuse` line and lets the request
     through. Only `enforce` returns 401 - and only for a socket with no
     verified tenant or no extension at all, which is a socket that should not
     be ending calls. Shipped in report, nothing can be refused here.

     It is deliberately NOT esl-manager's `HANGUP_TENANT_ENFORCE`: two
     processes, two unit files, flipped independently.

WHY `allowed_queue_uuids` IS SET HERE TOO. It is the one wire contract, defined
once in ../README.md section 6.1: absent means the carrier half is not
deployed, `null` means every contact centre, `[]` means none, a list means
those. If e09 is NOT applied, `mcmMonitorScopeNow` does not exist and the field
is left OFF the payload entirely rather than written as `[]` - `[]` means
"none" and would refuse every cross-user hang-up on the platform once reach
enforcement was flipped. Absent is the honest encoding for "the minter is not
deployed", and esl-manager reports it as `no-reach-on-request`.

WHAT THIS FILE IS. A webpack bundle whose modules are eval()-wrapped string
literals: newlines are the two characters backslash-n and quotes are
backslash-quote. Every inserted line therefore contains NO double quote and NO
newline, so it needs no escaping and cannot corrupt the enclosing string.
`node --check` proves the outer file parses; the harness additionally runs the
inserted bytes.
"""

MARKER = "MCM_HANGUP_TENANT_V1"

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
    " the client sent one. It lets a refusal say why instead of the button doing nothing.*/ "
    "socket.on(event, async (_event, _ack) => {",
)

# ---------------------------------------------------------------- anchor A2
OLD_RESCUE = '                    if (event === \\"call-hangup\\" && data.rescue) {'

STAMP = (
    "                    /*" + MARKER + " -- EVERY call-hangup, not only a rescue."
    " The tenant and the caller come from the verified token and overwrite whatever the"
    " browser sent. Additive: nothing existing is dropped. The stamp is unconditional;"
    " only HANGUP_IDENTITY_ENFORCE=enforce refuses, and it ships in report."
    " See edits/e14_socket_hangup_identity.py.*/\\n"
    "                    if (event === 'call-hangup') {\\n"
    "                        await SocketController.ensureVerifiedUser(socket);\\n"
    "                        const mcmU = (socket && socket.user) || {};\\n"
    "                        const mcmDomain = String(mcmU.domain || '').trim();\\n"
    "                        const mcmExt = String(mcmU.extension || '').trim();\\n"
    "                        const mcmBy = mcmU.uuid || mcmU.user_uuid || mcmU.userUuid || '';\\n"
    "                        data.domain = mcmDomain;\\n"
    "                        data.requested_by = mcmBy;\\n"
    "                        data.requested_extension = mcmExt;\\n"
    "                        data.supervisor_extension = mcmExt;\\n"
    "                        data.tenant_proof = 'socket-api';\\n"
    "                        try { if (typeof SocketController.mcmMonitorScopeNow === 'function') { "
    "const mcmScope = await SocketController.mcmMonitorScopeNow(socket); "
    "data.allowed_queue_uuids = (mcmScope && mcmScope.may_monitor === true) ? mcmScope.queue_uuids : []; } } "
    "catch (mcmErr) { }\\n"
    "                        const mcmEnforce = String(process.env.HANGUP_IDENTITY_ENFORCE || '').trim() === 'enforce';\\n"
    "                        if (!mcmDomain || !mcmExt) {\\n"
    "                            console.warn(JSON.stringify({ kind: 'hangup-identity', "
    "decision: mcmEnforce ? 'refused' : 'would-refuse', reason: 'no-verified-tenant', "
    "requested_by: mcmBy, target_uuid: data.uuid || data.call_uuid || data.sipCallId || '', "
    "domain: mcmDomain, at: new Date().toISOString() }));\\n"
    "                            if (mcmEnforce) { if (typeof _ack === 'function') _ack({ status: 401, ok: false, "
    "error: 'Sign in again to end a call.' }); return; }\\n"
    "                        }\\n"
    "                    }\\n"
)

NEW_RESCUE = STAMP + OLD_RESCUE

SPEC = {
    "marker": MARKER,
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    # Informational. The live file moved on 21 Sep 14:03; require_md5 is what refuses.
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. This edit stacks on e09 and on nothing else that was tested.
    "require_md5": [
        "0e459ea4ae44475f49eb96a4097a865e",
        "847ff134946f722dd0fe654d6c74775f",
    ],
    "require_md5_notes": {
        "0e459ea4ae44475f49eb96a4097a865e": "the 21 Sep 14:03 live bytes with e09 applied",
        "847ff134946f722dd0fe654d6c74775f": "the 15 Sep pinned replica with e09 applied",
    },
    "anchors": [
        (OLD_LOOP, 1),
        (OLD_RESCUE, 1),
        # e09 must already be on the file: this edit calls mcmMonitorScopeNow.
        ("MCM_C2_SOCKET_MONITOR_V1", 4),
        ("mcmMonitorScopeNow", 2),
        # Positive controls, in the same file, that the search can see presence.
        ("ensureVerifiedUser", 4),
        ("MCM_VERIFIED_TENANT_V1", 4),
        ("eslPublishConfernceEvents", 3),
        # Negative control: a zero proves nothing unless the same search finds
        # the four rows above.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("the hang-up loop's handler takes socket.io's ack callback", OLD_LOOP, NEW_LOOP, 1),
        ("stamp the verified tenant on every call-hangup", OLD_RESCUE, NEW_RESCUE, 1),
    ],
    "install": [],
    "guard_keys": [],
}
