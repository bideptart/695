"""socket-api dist/src/index.js - the internal service secret is a STRING LITERAL
compiled into the bundle, and the running process is using it. Read it from the
environment only, support a second value so it can be rotated without an outage,
and compare it in constant time.

Chained AFTER e21 (MCM_INTERNAL_CALL_AUTH_V1). Live on 104.194.8.181
(`mcm-api-new`) at /var/www/prod/socket-api/dist/src/index.js, pristine md5
93518945669af4363c6c261adae54400, 100,560 bytes, mtime 2026-09-21 14:03:35.

================================================================================
THE FINDING, MEASURED, NEVER PRINTED
================================================================================

socket-api's compiled settings module contains:

    PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET || "<a 259-byte literal>"

and that literal is BYTE FOR BYTE default-api's live `PRIVATE_CALL_SECRET`.
Compared by md5 only; the value was never printed, copied or written down:
both are 4ba642f1fd8a9066e8650db4b23436e9, 259 bytes.

socket-api is RUNNING on the fallback, not on an env var. Measured on 181,
read-only, 21 Sep 2026: `PRIVATE_CALL_SECRET` is 0 in
/var/www/prod/socket-api/.env (its seven keys are ENVIRONMENT, SERVER, PORT,
DB_CONNECTION_STR, DB_NAME, MAIN_API_URL, NOTIFICATION_API_URL) and 0 in the
running process's own /proc/715836/environ, which carries 61 variables.

And the same literal is committed into this repository inside two byte-identical
replicas of that bundle, on about twenty pushed branches including the release
candidate. See docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md. The
replicas in this package are redacted with a 259-byte placeholder. The chain pin
below therefore names TWO md5s and enforces both: the REAL live bytes, which is
what this patcher runs against on 181, and the redacted replica, which is what
the harness runs against here. Anything else is still refused, exit 3. After
this edit the two trees CONVERGE, because the literal is gone from both.

================================================================================
WHAT THIS EDIT DOES
================================================================================

1 · THE LITERAL IS DELETED. `PRIVATE_CALL_SECRET` is read from the environment
    and nowhere else. The fallback is not demoted, not renamed and not left as
    dead code - it is removed from the file, because the whole point is that the
    bytes stop carrying the credential. The harness asserts the literal is gone
    by searching the patched bytes for it.

2 · A MISSING VARIABLE DISABLES THE CREDENTIAL PATH, IT DOES NOT BREAK USER
    SOCKETS. With no `PRIVATE_CALL_SECRET` the value is the empty string, so
    `mcmInternalTokenOk` matches nothing and the credential login is dead.
    Ordinary user sockets are untouched: they are verified against default-api's
    `socket-verify`, which does not involve this secret at all.

    ONE LOUD START-UP LINE SAYS SO, every start, prefixed `[MCM_INTERNAL_SECRET]`.
    It names the state, never the value.

3 · TWO VALUES, SO ROTATION NEEDS NO OUTAGE. `PRIVATE_CALL_SECRET_NEXT` is
    accepted beside `PRIVATE_CALL_SECRET`. Both are checked; either matches.
    That is what lets the holders be switched over one at a time. The two-phase
    procedure is written out in ../README.md section 8.

4 · THE COMPARISON IS CONSTANT TIME. `mcmSameInternalSecret` folds the length
    difference in and then runs a FIXED 512 iterations whatever the inputs are.

    IT IS HAND-WRITTEN, AND THAT IS DELIBERATE, for the same reason e21 gives:
    `crypto` is not in this bundle at all (measured: `crypto` 0, `createHash` 0),
    every node builtin here arrives through webpack's own require, and pulling
    in a module webpack was not told to include is a crash at first use. This is
    the same decision e21 already made and the same shape of comparator.

5 · THE VALUE IS NEVER LOGGED. The start-up line reports `set` / `not set` and
    whether a second value is present. Nothing in this edit writes a token, a
    header or an `authorization` value to a log.

================================================================================
THE DEPLOY ORDER IS NOT OPTIONAL, AND GETTING IT WRONG IS AN OUTAGE
================================================================================

socket-api is running on the literal TODAY. Two things use it as a SENDER:
`MainApiService.callMainApi` for `user/list/chat` and for the AI call payload.
If this edit lands while the environment variable is unset, those two calls go
out with an empty token.

So the order is, and the README repeats it in the same words:

  STEP A  Put `PRIVATE_CALL_SECRET` into socket-api's environment with the
          value default-api is using TODAY, and restart socket-api.
          Nothing changes: the env var now shadows a literal that is the same
          string.
  STEP B  Apply this patcher. Still nothing changes: the value it reads is the
          value it was already using.
  STEP C  Only now rotate, using the two-value procedure in README section 8.

Applying B before A leaves socket-api with no credential at all.

================================================================================
WHAT THIS FILE IS
================================================================================

A webpack bundle whose modules are eval()-wrapped string literals: newlines are
the two characters backslash-n and quotes are backslash-quote. Every inserted
line contains NO double quote and NO raw newline. The fallback is removed with
a REGEX edit, not a fixed string, because this package must never contain the
literal it is deleting - the pattern matches the shape, not the value.
"""

MARKER = "MCM_INTERNAL_SECRET_SOURCE_V1"

# ---------------------------------------------------------------- anchor S1
# The settings module, immediately before the config object literal.
OLD_HEAD = "dotenv_1.default.config();\\nconst config = {\\n"

NEW_HEAD = (
    "dotenv_1.default.config();\\n"
    "/*" + MARKER + " -- the internal service credential used to be a string literal"
    " compiled into this bundle as the fallback for PRIVATE_CALL_SECRET, and the process was"
    " running on it. A credential inside a JavaScript file is not a credential. It is now read"
    " from the environment ONLY. An unset variable DISABLES the credential path - it does not"
    " break ordinary user sockets, which are verified against default-api - and says so loudly"
    " at start-up. PRIVATE_CALL_SECRET_NEXT is accepted beside it so every holder can be moved"
    " to a new value one at a time with no outage. The comparison is constant time and"
    " hand-written because crypto is not in this bundle. The value is never logged."
    " See edits/e22_socket_internal_secret_source.py and README section 8.*/\\n"
    "const mcmInternalSecret = String(process.env.PRIVATE_CALL_SECRET || '').trim();\\n"
    "const mcmInternalSecretNext = String(process.env.PRIVATE_CALL_SECRET_NEXT || '').trim();\\n"
    "const mcmSameInternalSecret = (a, b) => { "
    "const A = String(a == null ? '' : a), B = String(b == null ? '' : b), N = 512; "
    "let d = A.length ^ B.length; "
    "for (let i = 0; i < N; i++) { "
    "d |= ((i < A.length ? A.charCodeAt(i) : 0) ^ (i < B.length ? B.charCodeAt(i) : 0)); } "
    "return d === 0; };\\n"
    "const mcmInternalTokenOk = (given) => { "
    "const s = String(given == null ? '' : given).trim(); "
    "if (!s) return { ok: false, which: 'empty' }; "
    "const p = mcmInternalSecret ? mcmSameInternalSecret(mcmInternalSecret, s) : false; "
    "const n = mcmInternalSecretNext ? mcmSameInternalSecret(mcmInternalSecretNext, s) : false; "
    "if (p) return { ok: true, which: 'primary' }; "
    "if (n) return { ok: true, which: 'next' }; "
    "return { ok: false, which: mcmInternalSecret ? 'no-match' : 'secret-not-configured' }; };\\n"
    "if (!mcmInternalSecret) { console.warn('[MCM_INTERNAL_SECRET] PRIVATE_CALL_SECRET is NOT set"
    " in this process. The internal service credential is DISABLED: no credential login is"
    " accepted and internal calls go out without one. Ordinary user sockets are unaffected."
    " Set it BEFORE relying on any internal route - see backend-patches/c1-guard-dist/README.md"
    " section 8.'); }\\n"
    "else { console.log('[MCM_INTERNAL_SECRET] read from the environment. second value present: '"
    " + (mcmInternalSecretNext ? 'yes' : 'no') + '. length ' + mcmInternalSecret.length"
    " + '. the value is never logged.'); }\\n"
    "const config = {\\n"
)

# ---------------------------------------------------------------- anchor S2
# The fallback itself. A REGEX, because this package must not carry the literal.
OLD_FALLBACK_RE = (
    r"PRIVATE_CALL_SECRET: process\.env\.PRIVATE_CALL_SECRET \|\|\\n"
    r"        \\\"[\w.\-]{16,512}\\\",\\n"
)

NEW_FALLBACK = (
    "PRIVATE_CALL_SECRET: mcmInternalSecret,\\n"
    "    PRIVATE_CALL_SECRET_NEXT: mcmInternalSecretNext,\\n"
    "    mcmInternalTokenOk: mcmInternalTokenOk,\\n"
    "    mcmSameInternalSecret: mcmSameInternalSecret,\\n"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. This edit stacks on e09 + e14 + e16 + e18 + e31 + e21,
    # since 24 Sep 2026 (e31 inserted between e18 and e21). Re-measured on the
    # 22 Sep redacted base, the one this repo can reproduce for real; the
    # other three (21 Sep live/redacted, 22 Sep live) are OLD PINS, kept as
    # history, not carried forward - see e21's own docstring for why the
    # 21 Sep live snapshot cannot be re-measured any more.
    "require_md5": [
        "b20f5d79c5ac1c7e2a7718d4f8c88d95",
        "6cd81c9e3d29ed4dfe649cfcc500adc9",
    ],
    "require_md5_notes": {
        "b20f5d79c5ac1c7e2a7718d4f8c88d95":
            "the 22 Sep 11:40 redacted base with e09, e14, e16, e18, e31 and e21 applied -"
            " measured for real from backend-patches/live-bytes-181/20260922T1412Z/",
        "6cd81c9e3d29ed4dfe649cfcc500adc9":
            "the 21 Sep 14:03 redacted base with e09, e14, e16, e18, e31 and e21 applied -"
            " measured for real from live-bytes/20260921-1403/",
        # HISTORY ONLY, pre-24-Sep, e31 not yet in the chain. No longer accepted.
        "43d6ea0e091b166718b3bf144e348dcf": "OLD PIN: 22 Sep 11:40 live, e09+e14+e16+e18+e21, no e31",
        "0466e8c8be42a2ff7424a6dcddc45802": "OLD PIN: same, redacted, no e31",
        "f3ec02e36b86ea034653b38fb227475f": "OLD PIN: 21 Sep 14:03 live, e09+e14+e16+e18+e21, no e31",
        "9d2f6b7f349f9de1bff61915fa44aa1a": "OLD PIN: same, redacted, no e31",
    },
    "anchors": [
        (OLD_HEAD, 1),
        # e21 must already be on the file.
        ("MCM_INTERNAL_CALL_AUTH_V1", 4),
        ("MCM_TRANSCRIPT_IDENTITY_V1", 3),
        # The two places the same string is a socket LOGIN. e23 closes those;
        # they are counted here so this edit refuses a bundle that does not
        # have the shape the finding describes.
        ("if (!raw || raw === secret_1.default.PRIVATE_CALL_SECRET) return socket.user;", 1),
        ("if (authToken === secret_1.default.PRIVATE_CALL_SECRET) {", 1),
        ("secret_1.default.PRIVATE_CALL_SECRET", 4),
        # 8 pre-e31 + 2 from e31's own reads of PRIVATE_CALL_SECRET / _NEXT.
        ("PRIVATE_CALL_SECRET", 10),
        # e31 reads PRIVATE_CALL_SECRET_NEXT once (its own env source, ahead
        # of this edit which is what TEACHES the config object that name).
        ("PRIVATE_CALL_SECRET_NEXT", 1),
        ("mcmInternalTokenOk", 0),
        # Positive controls in the same file.
        ("mcmSameSecret", 2),
        ("dotenv_1.default.config();", 1),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "anchors_re": [
        # The fallback is there, exactly once, and its shape is what is claimed.
        (OLD_FALLBACK_RE, 1),
    ],
    "edits": [
        ("read the secret from the environment, with a second value and a constant-time compare",
         OLD_HEAD, NEW_HEAD, 1),
    ],
    "edits_re": [
        ("delete the compiled-in fallback literal", OLD_FALLBACK_RE, NEW_FALLBACK, 1),
    ],
    "install": [],
    "guard_keys": [],
}
