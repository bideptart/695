"""tenant-api dist/middlewares/PrivateCallAuth.js - compare the internal secret
in constant time, and accept a SECOND value so it can be rotated with no outage.

Live on 104.194.8.181 (`mcm-api-new`) at
/var/www/prod/tenant-api/dist/middlewares/PrivateCallAuth.js, md5
4b26650cd2f7881d9f2c07474bedf940, 601 bytes, mtime 2026-09-17 07:55:11.
Copied byte-for-byte into live-bytes/20260921-2100/. The file names the
variable and never contains its value.

WHAT IT DOES TODAY, IN FULL

    const token = req.headers.authorization?.split(" ")[1];
    if (process.env.PRIVATE_CALL_SECRET && process.env.PRIVATE_CALL_SECRET === token) {
        return next();
    }
    return res.status(401)...

Two things are wrong with that beside the missing second value:

  1 · `===` on a secret is not constant time. V8 compares strings byte by byte
      and stops at the first difference, so how long the comparison takes
      depends on how much of the guess is right. default-api's copy of this same
      middleware already does it properly - sha256 both sides to a fixed length,
      then `timingSafeEqual` - and this edit uses that identical shape, on
      purpose, so the two accepters of ONE credential do not drift apart.

  2 · it is compared against the raw environment string, untrimmed. A trailing
      newline in an `.env` would make every caller fail with no explanation.
      The expected value is now trimmed, the same way default-api trims it.

WHAT IS DELIBERATELY NOT CHANGED. The scheme is still not checked. Today any
two-word `Authorization` header whose second word is the secret is accepted,
and this edit keeps exactly that acceptance set, minus the timing leak. Adding
a `Bearer` requirement is a real hardening and default-api already has it, but
it would change which callers pass, and no caller of tenant-api's internal
routes has been identified from here. It is written down as OPEN rather than
slipped in beside a rotation change.

This file is ordinary CommonJS, not a webpack bundle, so the edits below carry
real newlines and real double quotes.
"""

MARKER = "MCM_TENANT_PRIVATE_CALL_DUAL_V1"

# ---------------------------------------------------------------- anchor N1
OLD_HEAD = "exports.PrivateCallAuth = void 0;\n"

NEW_HEAD = (
    "exports.PrivateCallAuth = void 0;\n"
    "const crypto_1 = require(\"crypto\");\n"
    "/* " + MARKER + ": this middleware used to compare the internal service secret with ===,\n"
    "   which stops at the first wrong byte and so leaks how much of a guess is right. Both\n"
    "   sides are now hashed to a fixed length and compared with timingSafeEqual - the same\n"
    "   shape default-api's copy of this middleware already uses, so the two accepters of one\n"
    "   credential cannot drift apart. PRIVATE_CALL_SECRET_NEXT is accepted beside the primary\n"
    "   so every holder can be moved across one at a time with no outage. The value is never\n"
    "   logged. See backend-patches/c1-guard-dist/README.md section 8. */\n"
    "const mcmSameSecret = (expected, given) => {\n"
    "    const a = crypto_1.createHash(\"sha256\").update(String(expected), \"utf8\").digest();\n"
    "    const b = crypto_1.createHash(\"sha256\").update(String(given), \"utf8\").digest();\n"
    "    return crypto_1.timingSafeEqual(a, b);\n"
    "};\n"
)

# ---------------------------------------------------------------- anchor N2
OLD_DECISION = (
    "    if (process.env.PRIVATE_CALL_SECRET && process.env.PRIVATE_CALL_SECRET === token) {\n"
    "        return next();\n"
    "    }\n"
)

NEW_DECISION = (
    "    const expectedSecret = String(process.env.PRIVATE_CALL_SECRET || \"\").trim();\n"
    "    const expectedSecretNext = String(process.env.PRIVATE_CALL_SECRET_NEXT || \"\").trim();\n"
    "    const mcmSecretMatched = Boolean(token)\n"
    "        && ((Boolean(expectedSecret) && mcmSameSecret(expectedSecret, token))\n"
    "            || (Boolean(expectedSecretNext) && mcmSameSecret(expectedSecretNext, token)));\n"
    "    if (mcmSecretMatched) {\n"
    "        return next();\n"
    "    }\n"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "tenant-api (104.194.8.181, /var/www/prod/tenant-api/dist)",
    "target": "middlewares/PrivateCallAuth.js",
    "expected_md5": "4b26650cd2f7881d9f2c07474bedf940",
    "require_md5": [
        "4b26650cd2f7881d9f2c07474bedf940",
    ],
    "require_md5_notes": {
        "4b26650cd2f7881d9f2c07474bedf940":
            "the live bytes read from 181 on 21 Sep 2026, mtime 2026-09-17 07:55:11",
    },
    "anchors": [
        (OLD_HEAD, 1),
        (OLD_DECISION, 1),
        ("PRIVATE_CALL_SECRET", 2),
        ("Unauthorized Access", 1),
        # Nothing here is constant time and nothing knows a second value today.
        # Zero is meaningful because every row above is positive.
        ("timingSafeEqual", 0),
        ("createHash", 0),
        ("PRIVATE_CALL_SECRET_NEXT", 0),
        # Positive control, in the same file.
        ("req.headers.authorization", 1),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_file", 0),
    ],
    "edits": [
        ("a constant-time comparator, the same shape default-api uses", OLD_HEAD, NEW_HEAD, 1),
        ("accept either value, in constant time, trimmed", OLD_DECISION, NEW_DECISION, 1),
    ],
    "install": [],
    "guard_keys": [],
}
