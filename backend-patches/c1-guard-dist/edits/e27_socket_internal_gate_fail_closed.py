"""socket-api dist/src/index.js - the internal HTTP gate's credential test must
fail CLOSED when the secret is not configured, and must accept the rotation's
second value like every other accepter on the platform.

Closes D-R3(b) of docs/FINAL-REAUDIT-SECURITY-RC2-2026-09-21.md.

Chained AFTER e26 (MCM_RELAY_FIELD_ALLOWLIST_V1). Base md5
4035c7bf93e6bf6217b1e6a2fa6e0331.

================================================================================
WHAT IS WRONG, IN ONE LINE
================================================================================

e21 wrote, deliberately and with its reasons set out:

    const want = String(process.env.PRIVATE_CALL_SECRET || '').trim();
    if (!want) return { ok: true, why: 'secret-not-configured' };

The reasoning was sound at the time: the credential was a literal published in
the bundle, so the test authenticated nothing, and a missing environment
variable must never take nineteen routes down. But README section 8.1 records
that socket-api has `PRIVATE_CALL_SECRET` absent from its `.env` AND absent
from its running process's `/proc/<pid>/environ` - it was running on the
compiled literal that e22 deletes. So the moment e22 lands without the ENV step
in front of it, `want` is empty, this returns `ok:true`, and the only test left
is `mcmPeerOk`, which accepts `172.17.*` - the docker bridge, with six
containers on the box.

Fail-open plus a deleted literal is a gate that refuses nothing.

================================================================================
WHAT THIS EDIT DOES
================================================================================

1 · FAIL CLOSED. No secret configured means the credential test says NO. It
    does not take the routes down, because `INTERNAL_CALL_ENFORCE` and
    `INTERNAL_WEBHOOK_ENFORCE` both ship UNSET, which is report mode: the gate
    logs one `would-refuse` line naming `secret-not-configured` and calls
    `next()` exactly as before. The behaviour only changes for an operator who
    has turned enforcement ON without giving the process a secret - and that
    operator should be refused, loudly, rather than served.

2 · THE SECOND VALUE. `PRIVATE_CALL_SECRET_NEXT` is accepted beside the primary,
    the same way e22 does for sockets and e24/e25 do for default-api's and
    tenant-api's `PrivateCallAuth`. Without this, phase 2 of the rotation in
    README section 8 would move the senders to the new value and socket-api's
    HTTP gate would start refusing them. The comparison stays hand-written and
    constant time - `crypto` is not in this bundle - and now folds BOTH
    candidates so the answer does not depend on which one matched.

3 · A LOUD START-UP LINE, in this module, consistent with the one e22 prints in
    the entry module. It prints once, at load, names the gate as disabled, and
    never prints a value or a length.

4 · THE PEER TEST ALONE NEVER GRANTS. `mcmInternalGate` already required
    `peer.ok && cred.ok`; that line is left exactly as it is and given the
    comment it should always have had, because the docker bridge is an internal
    peer and is not a credential.

WHAT THIS FILE IS. A webpack bundle whose modules are eval()-wrapped string
literals: newlines are the two characters backslash-n and quotes are
backslash-quote. Every inserted line contains NO double quote and NO newline.
The `split(/\\s+/)` in the original is written in the source below with the
doubling that survives that escaping; it is copied through unchanged.
"""

MARKER = "MCM_INTERNAL_GATE_FAIL_CLOSED_V1"

# ------------------------------------------------------------- anchor F1
OLD_SECRET_OK = (
    "const mcmSecretOk = (req) => { try { "
    "const want = String(process.env.PRIVATE_CALL_SECRET || '').trim(); "
    "if (!want) return { ok: true, why: 'secret-not-configured' }; "
    "const given = String((req && req.headers && req.headers.authorization) || '').trim(); "
    "if (!given) return { ok: false, why: 'no-credential' }; "
    "const parts = given.split(/\\\\s+/); "
    "if (parts.length !== 2 || String(parts[0]).toLowerCase() !== 'bearer') "
    "return { ok: false, why: 'malformed-credential' }; "
    "return { ok: mcmSameSecret(want, parts[1]), why: 'credential' }; } "
    "catch (e) { return { ok: false, why: 'credential-check-failed' }; } };\\n"
)

NEW_SECRET_OK = (
    "/*" + MARKER + " -- e21 made this fail OPEN on an unset variable so a missing env var could"
    " not take nineteen routes down. e22 then deletes the compiled literal the process was actually"
    " running on, so fail-open plus no literal is a gate that refuses nothing and leaves only the"
    " peer test, which accepts the docker bridge. It now fails CLOSED. That is safe because both"
    " switches ship unset, which is report mode: a would-refuse line is written and next() is still"
    " called. PRIVATE_CALL_SECRET_NEXT is accepted beside the primary so the rotation in README"
    " section 8 does not need an outage. See edits/e27_socket_internal_gate_fail_closed.py.*/\\n"
    "const mcmSecretPrimary = () => String(process.env.PRIVATE_CALL_SECRET || '').trim();\\n"
    "const mcmSecretNext = () => String(process.env.PRIVATE_CALL_SECRET_NEXT || '').trim();\\n"
    "const mcmSecretOk = (req) => { try { "
    "const want = mcmSecretPrimary(); const alt = mcmSecretNext(); "
    "if (!want && !alt) return { ok: false, why: 'secret-not-configured' }; "
    "const given = String((req && req.headers && req.headers.authorization) || '').trim(); "
    "if (!given) return { ok: false, why: 'no-credential' }; "
    "const parts = given.split(/\\\\s+/); "
    "if (parts.length !== 2 || String(parts[0]).toLowerCase() !== 'bearer') "
    "return { ok: false, why: 'malformed-credential' }; "
    "const a = want ? mcmSameSecret(want, parts[1]) : false; "
    "const b = alt ? mcmSameSecret(alt, parts[1]) : false; "
    "return { ok: (a || b), why: a ? 'credential' : (b ? 'credential-next' : 'credential-no-match') }; } "
    "catch (e) { return { ok: false, why: 'credential-check-failed' }; } };\\n"
    "if (!mcmSecretPrimary() && !mcmSecretNext()) { console.warn('[MCM_INTERNAL_GATE] neither"
    " PRIVATE_CALL_SECRET nor PRIVATE_CALL_SECRET_NEXT is set in this process. The credential test"
    " on the internal HTTP routes now says NO to every request. While INTERNAL_CALL_ENFORCE and"
    " INTERNAL_WEBHOOK_ENFORCE are unset this only writes would-refuse lines and nothing is"
    " refused. Set the variable and restart BEFORE turning either switch on. No value is ever"
    " printed by this line.'); }\\n"
)

# ------------------------------------------------------------- anchor F2
OLD_OK = "    const ok = peer.ok && cred.ok;\\n"
NEW_OK = (
    "    /*" + MARKER + " -- BOTH, always. The peer address alone never grants: 172.17.* is the"
    " docker bridge and six containers run on this box, so being an internal peer is a location,"
    " not a credential.*/\\n"
    "    const ok = peer.ok && cred.ok;\\n"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. e09 + e14 + e16 + e18 + e31 + e21 + e22 + e23 + e26,
    # since 24 Sep 2026 (e31 inserted between e18 and e21). Re-measured on the
    # 22 Sep redacted base; OLD PINS below (pre-e31) kept as history.
    "require_md5": [
        "5681214f88e264636f3cd3e2f07f802b",
        "0f9a115cd479462801a7e86f24fa119e",
    ],
    "require_md5_notes": {
        "5681214f88e264636f3cd3e2f07f802b":
            "the 22 Sep 11:40 redacted base with e09, e14, e16, e18, e31, e21, e22, e23 and"
            " e26 applied - measured for real from backend-patches/live-bytes-181/20260922T1412Z/",
        "0f9a115cd479462801a7e86f24fa119e":
            "the 21 Sep 14:03 redacted base with e09, e14, e16, e18, e31, e21, e22, e23 and"
            " e26 applied - measured for real from live-bytes/20260921-1403/",
        "f5c0f2244dbbb331e07fe6302d290418": "OLD PIN, pre-24-Sep: same without e31. No longer accepted",
        "4035c7bf93e6bf6217b1e6a2fa6e0331": "OLD PIN, pre-24-Sep: 21 Sep bytes, without e31. No longer accepted",
    },
    "anchors": [
        (OLD_SECRET_OK, 1),
        (OLD_OK, 1),
        # The chain really is underneath us.
        ("MCM_RELAY_FIELD_ALLOWLIST_V1", 3),
        ("MCM_INTERNAL_CALL_AUTH_V1", 4),
        ("mcmSameSecret", 2),
        # The fail-open branch is there exactly once, and nothing accepts the
        # second value on this route yet. Zero is meaningful next to the
        # positives above and below.
        ("ok: true, why: 'secret-not-configured'", 1),
        ("mcmSecretPrimary", 0),
        ("[MCM_INTERNAL_GATE]", 0),
        # Positive controls, in the same file. 3 pre-e31 + 1 from e31's own
        # read of PRIVATE_CALL_SECRET_NEXT.
        ("PRIVATE_CALL_SECRET_NEXT", 4),
        ("mcmPeerOk", 4),
        ("INTERNAL_WEBHOOK_ENFORCE", 3),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("the credential test fails closed and accepts the rotation's second value",
         OLD_SECRET_OK, NEW_SECRET_OK, 1),
        ("say out loud that the peer address alone never grants", OLD_OK, NEW_OK, 1),
    ],
    "install": [],
    "guard_keys": [],
}
