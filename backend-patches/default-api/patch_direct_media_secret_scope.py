#!/usr/bin/env python3
"""B-NEW-3 - stop the switch's shared secret from opening call recordings.

THE HOLE (proved live on 181, 19 Sep 2026)

`GET /api/media/direct/:uuid/:type/:file_name` is guarded by `directTypeGuard`.
It lets `fax` and `video_recording` through with no credential (by design), and
for EVERY OTHER type it accepts `Authorization: Bearer <PRIVATE_CALL_SECRET>` -
call `recording` included.

`PRIVATE_CALL_SECRET` is one static string sitting in world-readable files on the
switch host: `/opt/fs-configuration-manager/.env` and `/opt/esl-manager/.env` are
both `-rw-r--r--`, and the string is embedded in the `fs-configuration-manager`
and `fs-xml-api` binaries. Anyone who can read it and reach the route can pull any
company's call recordings, bypassing the per-recording permission check that
guards the authenticated `/:uuid/:type/:file_name` route.

Proved with attack-plus-control against api2 (the guard ADMITTED these; the 404 is
"no object at that key", i.e. the request reached storage):

    ATTACK  secret + type=recording   -> 404   (admitted)
    ATTACK  secret + type=voicemail   -> 404   (admitted)
    ATTACK  secret + type=mms         -> 404   (admitted)
    CONTROL wrong secret + recording  -> 401   (refused - the guard works)
    CONTROL no header    + recording  -> 401   (refused)
    CONTROL secret + type=greeting    -> 404   (admitted - the legitimate use)

WHAT THE SWITCH ACTUALLY NEEDS: `greeting`, AND NOTHING ELSE

  * `fs-configuration-manager` builds exactly ONE /direct/ URL. Its only such
    format string is `%s/direct/%s/greeting/%s`; total count of "/direct/" strings
    in that binary is 1 (that is the control - there is no second caller hiding).
  * IVR prompts are NOT fetched through this route. The switch plays them from the
    local filesystem (`/etc/freeswitch/sounds/en/us/callie/...`).
  * `voicemail-process.py` does touch the media API, but via
    `POST /api/media/direct/upload/url` with `type: "recording"` - the UPLOAD
    route, guarded by PrivateCallAuth. It is a different route and this patch does
    not affect it.

WHY `voicemail` IS DELIBERATELY EXCLUDED

An earlier draft of this fix allowed greeting/prompt/voicemail as "the audio
library". That was wrong and is corrected here. The `voicemail` type holds audio a
CALLER LEFT - customer content of the same sensitivity as a recording. Nothing
fetches it through this route, so allowing it would have re-opened the leak this
patch exists to close, one type to the left.

`prompt` is allowed. Nothing was found fetching it here either, but it is the same
sensitivity class as `greeting` - audio the switch plays to anybody who dials in -
so allowing it costs nothing and protects against an IVR caller not found by the
searches above. If a reviewer wants it tighter, dropping "prompt" from
DIRECT_SECRET_TYPES is a one-word edit and the greeting control still passes.

SO: the secret is accepted ONLY for `greeting` and `prompt`. Every other type -
`recording`, `voicemail`, `mms`, `profile`, anything new - is refused 401 even
with a VALID secret. `fax` and `video_recording` keep their existing no-credential
public access, untouched.

SOURCE TWIN

docs/security-fixes-20260919/bnew3-default-api-mediaRoute.diff. NOT applied, and
it must NOT be dropped onto the default-api tree as it stands: that tree carries
~154 uncommitted files of the campaign builder's work, and building from it would
ship their unfinished work. Fold the twin in WITH that builder. NOTE: the twin
still lists `voicemail`; take the allowlist from THIS file, which is correct.

USAGE

    python3 patch_direct_media_secret_scope.py <path to dist/routers/mediaRoute.js>
    python3 patch_direct_media_secret_scope.py --check <path>    # report only

Idempotent: marker checked first, every anchor asserted to appear exactly once, a
second run prints ALREADY APPLIED and leaves the file byte identical. Backs the
file up in the same operation that rewrites it.
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_DIRECT_SECRET_SCOPE_V1"

ANCHOR_PUBLIC_TYPES = 'const DIRECT_PUBLIC_TYPES = new Set(["fax", "video_recording"]);\n'

SECRET_TYPES_DECL = '''/*{marker}*/
/* B-NEW-3: the ONLY types the switch's shared secret may open. The switch fetches
   `greeting` and nothing else (fs-configuration-manager's single /direct/ format
   string is `%s/direct/%s/greeting/%s`); `prompt` is allowed as the same
   sensitivity class - audio played to any inbound caller. `recording`,
   `voicemail`, `mms` and every other type are refused even with a valid secret,
   because that secret is world-readable on the switch host. */
const DIRECT_SECRET_TYPES = new Set(["greeting", "prompt"]);
'''.format(marker=MARKER)

ANCHOR_SECRET_IF = (
    '    if (expectedSecret && parts.length === 2 && parts[0].toLowerCase() === "bearer" '
    '&& parts[1] === expectedSecret) {\n'
    '        return next();\n'
    '    }\n'
)

REPLACEMENT_SECRET_IF = (
    '    const mcmSecretType = String(type || "").trim().toLowerCase();\n'
    '    if (DIRECT_SECRET_TYPES.has(mcmSecretType) && expectedSecret && parts.length === 2 '
    '&& parts[0].toLowerCase() === "bearer" && parts[1] === expectedSecret) {\n'
    '        return next();\n'
    '    }\n'
)

REQUIRED_SYMBOLS = {
    "PRIVATE_CALL_SECRET": "the internal secret this guard checks",
    "directTypeGuard": "the guard being scoped",
}


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    if not args:
        raise SystemExit("usage: patch_direct_media_secret_scope.py [--check] <dist/routers/mediaRoute.js>")

    path = pathlib.Path(args[0])
    if not path.is_file():
        raise SystemExit("ABORT: no such file: %s" % path)

    source = path.read_text()
    print("file:   %s" % path)
    print("md5:    %s" % md5(path))

    if MARKER in source:
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        print("md5 unchanged: %s" % md5(path))
        return 0

    for symbol, why in REQUIRED_SYMBOLS.items():
        if symbol not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))

    for name, anchor in (("ANCHOR_PUBLIC_TYPES", ANCHOR_PUBLIC_TYPES), ("ANCHOR_SECRET_IF", ANCHOR_SECRET_IF)):
        n = source.count(anchor)
        if n != 1:
            raise SystemExit(
                "ABORT: expected %s exactly once, found %d - the compiled file has drifted; "
                "re-read the live guard before patching" % (name, n)
            )

    patched = source.replace(ANCHOR_PUBLIC_TYPES, ANCHOR_PUBLIC_TYPES + SECRET_TYPES_DECL, 1)
    patched = patched.replace(ANCHOR_SECRET_IF, REPLACEMENT_SECRET_IF, 1)

    # The declaration must end up ABOVE the use, or the const is in its TDZ.
    if patched.index("const DIRECT_SECRET_TYPES") > patched.index("DIRECT_SECRET_TYPES.has("):
        raise SystemExit("ABORT: DIRECT_SECRET_TYPES would be used before it is declared")
    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")

    if check_only:
        print("CHECK ONLY: both anchors found exactly once; the patch fits. Nothing written.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_name(path.name + ".bak-secretscope-" + stamp)
    shutil.copy2(str(path), str(backup))          # back up in the same operation that writes
    path.write_text(patched)
    print("backup: %s" % backup)
    print("PATCHED. new md5: %s" % md5(path))
    print("Next: node --check %s   then reload (deploy step, owner approval)." % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
