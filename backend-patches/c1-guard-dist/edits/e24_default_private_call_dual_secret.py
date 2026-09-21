"""default-api dist/middlewares/PrivateCallAuth.js - accept a SECOND internal
secret, so the credential can be rotated one holder at a time with no outage.

Live on 104.194.8.181 (`mcm-api-new`) at
/var/www/prod/default-api/dist/middlewares/PrivateCallAuth.js, md5
6834e0a3b7495d91e29b233788714af8, 2,303 bytes, mtime 2026-09-10 09:25:58.
Copied byte-for-byte into live-bytes/20260921-2100/. The file names the
variable and never contains its value.

WHY. This middleware is the accepter for the platform's one internal service
credential. Today it knows exactly one value, so rotating that value means
every holder has to change in the same instant - and there are, measured on
181, at least eleven holders across default-api, tenant-api, chat-api,
campaign-api, security-api, esl-manager, fs-configuration-manager, the two
/opt/mcm-livekit agents and FreeSWITCH's own config.lua. That is not a
rotation, it is an outage with a rotation inside it.

With `PRIVATE_CALL_SECRET_NEXT` the sequence becomes: teach every ACCEPTER the
new value as NEXT, move the SENDERS across one at a time, promote NEXT to
primary, delete the old. Section 8 of ../README.md writes that out.

WHAT IS NOT CHANGED. The comparison was already constant time and stays exactly
as it is - `sha256` both sides to a fixed length, then `timingSafeEqual`. The
Bearer scheme check, the single-token requirement and both 401 bodies are
untouched. Fail-closed is preserved: with NEITHER value configured the
middleware still refuses everything.

THE ONE WIDENING, NAMED. While both variables are set, two different strings
open these routes instead of one. That is the whole point, and it is why the
last step of the procedure - remove the old value - is a step and not an
afterthought.

This file is ordinary CommonJS, not a webpack bundle, so the edits below carry
real newlines and real double quotes.
"""

MARKER = "MCM_PRIVATE_CALL_DUAL_SECRET_V1"

# ---------------------------------------------------------------- anchor D1
OLD_EXPECT = (
    "    const expectedSecret = (_a = process.env.PRIVATE_CALL_SECRET) === null "
    "|| _a === void 0 ? void 0 : _a.trim();\n"
)

NEW_EXPECT = (
    "    /* " + MARKER + ": a second value, so every holder of the internal credential can be\n"
    "       moved across one at a time instead of all in the same instant. Both are accepted\n"
    "       while the rotation runs; removing the old one is the last step, not an optional\n"
    "       tidy-up. See backend-patches/c1-guard-dist/README.md section 8. */\n"
    "    const expectedSecret = (_a = process.env.PRIVATE_CALL_SECRET) === null "
    "|| _a === void 0 ? void 0 : _a.trim();\n"
    "    const expectedSecretNext = String(process.env.PRIVATE_CALL_SECRET_NEXT || \"\").trim();\n"
    "    const anySecretConfigured = Boolean(expectedSecret) || Boolean(expectedSecretNext);\n"
)

# ---------------------------------------------------------------- anchor D2
OLD_GATE = "    if (!expectedSecret || !authorization) {\n"
NEW_GATE = "    if (!anySecretConfigured || !authorization) {\n"

# ---------------------------------------------------------------- anchor D3
OLD_MATCH = (
    "    if (scheme.toLowerCase() === \"bearer\" && token && extraParts.length === 0 "
    "&& sameSecret(expectedSecret, token)) {\n"
)
NEW_MATCH = (
    "    const mcmSecretMatched = (Boolean(expectedSecret) && sameSecret(expectedSecret, token))\n"
    "        || (Boolean(expectedSecretNext) && sameSecret(expectedSecretNext, token));\n"
    "    if (scheme.toLowerCase() === \"bearer\" && token && extraParts.length === 0 "
    "&& mcmSecretMatched) {\n"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "middlewares/PrivateCallAuth.js",
    "expected_md5": "6834e0a3b7495d91e29b233788714af8",
    "require_md5": [
        "6834e0a3b7495d91e29b233788714af8",
    ],
    "require_md5_notes": {
        "6834e0a3b7495d91e29b233788714af8":
            "the live bytes read from 181 on 21 Sep 2026, mtime 2026-09-10 09:25:58",
    },
    "anchors": [
        (OLD_EXPECT, 1),
        (OLD_GATE, 1),
        (OLD_MATCH, 1),
        # The constant-time comparison this edit keeps and reuses.
        ("timingSafeEqual", 1),
        ("const sameSecret = (expected, given) => {", 1),
        ("Unauthorized Access #1", 1),
        ("Unauthorized Access #2", 1),
        # Nothing knows a second value today.
        ("PRIVATE_CALL_SECRET_NEXT", 0),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_file", 0),
    ],
    "edits": [
        ("read a second internal secret", OLD_EXPECT, NEW_EXPECT, 1),
        ("fail closed only when NEITHER value is configured", OLD_GATE, NEW_GATE, 1),
        ("accept either value, both in constant time", OLD_MATCH, NEW_MATCH, 1),
    ],
    "install": [],
    "guard_keys": [],
}
