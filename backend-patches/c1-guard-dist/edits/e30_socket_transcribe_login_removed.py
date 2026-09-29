"""socket-api dist/src/index.js - the internal service credential stops being a
SOCKET LOGIN at all. Not guarded harder. Removed.

Closes D-R5 of docs/FINAL-REAUDIT-SECURITY-RC2-2026-09-21.md.

Chained AFTER e27 (MCM_INTERNAL_GATE_FAIL_CLOSED_V1). Base md5
e956767439558fee9f11ee503c572efd.

================================================================================
WHY REMOVE RATHER THAN GUARD
================================================================================

e23 made the credential login require an internal peer address as well as the
credential, and shipped it in report mode because the lane could not establish
who legitimately opens a `transcribe` socket. README section 8.5 and ORDER step
38 both say so, in as many words.

The re-audit established it: NOBODY does. Host 181, counts only:

    connectionTranscribe in every file under /root/.pm2/logs/      0
    userType: transcribe                                           0
    Transcribe socket connected                                    0
    CONTROL connectionRegister                                31,362
    CONTROL userType: (all types)                             31,368

The logger works and the retention covers thirty-one thousand real connections.
Nothing has ever logged in this way. And the only other file on the platform
that names `transcribe-con` / `transcribe-detail` is chat-api's bundle, which
has `transcribe-con` 0, `transcribe-detail` 1 and `socket.io-client` 0 - it is
the NATS consumer of `chat.transcribe.detail`, not a socket client. It cannot
open this socket. Control for that search: the same `grep -rl` for
`call-hangup` returns 20+ files; the negative control returns none.

A credential login with no user is attack surface with no benefit. And the
credential is readable out of a mode-644 pm2 log today (D-R2), so "guarded by
an internal peer address" is the only thing standing between a local account
and a socket that returns early from `ensureVerifiedUser` - the one function
every guard in this package stands on.

================================================================================
WHAT THIS EDIT DOES
================================================================================

`mcmInternalSocketDecide` now decides on ONE thing: the credential is not a
socket login. When the presented token matches the internal credential it
returns `matched: true` and `allow` false under enforce, true under report -
and the peer address is not consulted at all for that decision. It is still
READ and still logged, so the report period shows where such a login would have
come from, which is the evidence the owner needs before flipping the switch.

Both acceptance sites already handle `matched && !allow` correctly and are NOT
touched by this edit:

  `ensureVerifiedUser`  `socket.user = null; return null;` - so every stamp
                        downstream fails closed rather than silently trusting a
                        user with no tenant.
  the connection guard  `next(new Error(...))` through socket.io's own path.

THE SWITCH IS ITS OWN, AND IT SHIPS UNSET. `TRANSCRIBE_LOGIN_REMOVED` -
separate from `INTERNAL_SOCKET_ENFORCE`, because e23's switch also governs the
peer test and an operator must be able to remove the login without deciding
anything about peer addresses. Unset is report: one `would-refuse` line with
reason `socket-login-removed` and the login still works. Only the literal word
`enforce` refuses. A typo reports.

WATCH FOR, BEFORE FLIPPING IT. One working day of:

    grep -c 'socket-login-removed' /root/.pm2/logs/socket-api-out-*.log
    grep -c 'connectionRegister'   /root/.pm2/logs/socket-api-out-*.log   (the control)

The first must be 0 and the second must be large. If the first is not 0,
something DOES use this login and the re-audit's zero was wrong; find it before
enforcing.

WHAT IS NOT DONE HERE, AND WHY. The `transcribe` BRANCH itself -
`connectionTranscribe` and its three handlers - is left on the file. Deleting
it is a source change in socket-api's TypeScript, not a dist patch, and cutting
dead branches out of a webpack bundle by hand is how a bundle stops parsing.
With this edit nothing can ever reach that branch, which is the security
outcome; removing the code is tidying, and belongs with the owner's developer
in the real repository.

WHAT THIS FILE IS. A webpack bundle whose modules are eval()-wrapped string
literals: newlines are the two characters backslash-n and quotes are
backslash-quote. Every inserted line contains NO double quote and NO newline.
"""

MARKER = "MCM_TRANSCRIBE_LOGIN_REMOVED_V1"

# ------------------------------------------------------------- anchor T1
OLD_DECIDE = (
    "mcmInternalSocketDecide: (socket, token, where) => { try { "
    "const t = mcmInternalTokenOk(token); "
    "if (!t.ok) return { matched: false, allow: false, reason: t.which }; "
)

NEW_DECIDE = (
    "/*" + MARKER + " -- the internal credential is no longer a socket login at all. The"
    " re-audit established that nobody has ever used it: connectionTranscribe is 0 across every"
    " pm2 log on 181, against a control of 31,362 connectionRegister. A credential login with no"
    " user is attack surface with no benefit, and that credential is readable from a mode-644 log"
    " today. The peer address is still READ and still logged so the report period shows where such"
    " a login would have come from, but it no longer decides anything. Report-first under its OWN"
    " switch, TRANSCRIBE_LOGIN_REMOVED, which ships unset. See"
    " edits/e30_socket_transcribe_login_removed.py.*/\\n"
    "mcmInternalSocketDecide: (socket, token, where) => { try { "
    "const t = mcmInternalTokenOk(token); "
    "if (!t.ok) return { matched: false, allow: false, reason: t.which }; "
    "const mcmRemoved = String(process.env.TRANSCRIBE_LOGIN_REMOVED || '').trim() === 'enforce'; "
    "try { const rq = (socket && socket.request) || {}; const hk = (socket && socket.handshake) || {}; "
    "const seen = String((rq.connection && rq.connection.remoteAddress) "
    "|| (rq.socket && rq.socket.remoteAddress) "
    "|| (socket && socket.conn && socket.conn.remoteAddress) || hk.address || '').trim(); "
    "console.warn(JSON.stringify({ kind: 'internal-socket-login', "
    "decision: mcmRemoved ? 'refused' : 'would-refuse', reason: 'socket-login-removed', "
    "gate: 'TRANSCRIBE_LOGIN_REMOVED', where: String(where || ''), which: t.which, "
    "peer_ip: seen, at: new Date().toISOString() })); } catch (e2) { } "
    "return { matched: true, allow: !mcmRemoved, reason: 'socket-login-removed' }; "
    "/* everything below is the e23 peer test, now unreachable and kept for the auditor and for"
    " --rollback */ "
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. e09 + e14 + e16 + e18 + e31 + e21 + e22 + e23 + e26 + e27,
    # since 24 Sep 2026 (e31 inserted between e18 and e21). Re-measured on the
    # 22 Sep redacted base; OLD PINS below (pre-e31) kept as history. No
    # anchor count in this file moved - e31 does not touch anything e30 reads.
    "require_md5": [
        "7f0328b75a881b671f531abdbcc68454",
        "21d8f6fa30fa97d30c14f2028d95d7a4",
    ],
    "require_md5_notes": {
        "7f0328b75a881b671f531abdbcc68454":
            "the 22 Sep 11:40 redacted base with e09, e14, e16, e18, e31, e21, e22, e23, e26"
            " and e27 applied - measured for real from backend-patches/live-bytes-181/20260922T1412Z/",
        "21d8f6fa30fa97d30c14f2028d95d7a4":
            "the 21 Sep 14:03 redacted base with e09, e14, e16, e18, e31, e21, e22, e23, e26"
            " and e27 applied - measured for real from live-bytes/20260921-1403/",
        "b78da70864d5be92b318564c0444fe63": "OLD PIN, pre-24-Sep: same without e31. No longer accepted",
        "e956767439558fee9f11ee503c572efd": "OLD PIN, pre-24-Sep: 21 Sep bytes, without e31. No longer accepted",
    },
    "anchors": [
        (OLD_DECIDE, 1),
        # The chain really is underneath us.
        ("MCM_INTERNAL_GATE_FAIL_CLOSED_V1", 2),
        ("MCM_INTERNAL_SOCKET_LOGIN_V1", 3),
        ("mcmInternalTokenOk", 4),
        # Both acceptance sites must already handle a refusal. They are not
        # edited here; the decision changes under them.
        ("if (mcmInt.matched) { if (mcmInt.allow) return socket.user; socket.user = null; return null; }", 1),
        ("return next(new Error('Unauthorized: the internal credential is not accepted from this address'));", 1),
        # Nothing names the new switch today. Zero is meaningful beside the
        # positives above and below.
        ("TRANSCRIBE_LOGIN_REMOVED", 0),
        ("socket-login-removed", 0),
        # Positive controls, in the same file.
        ("INTERNAL_SOCKET_ENFORCE", 2),
        ("connectionTranscribe", 4),
        ("transcribe-detail", 2),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("the internal credential stops being a socket login", OLD_DECIDE, NEW_DECIDE, 1),
    ],
    "install": [],
    "guard_keys": [],
}
