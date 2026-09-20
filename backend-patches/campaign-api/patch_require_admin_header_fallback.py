#!/usr/bin/env python3
"""CC-5 - campaign-api's RequireAdmin must not read the x-user-role header again.

READ THIS FIRST. DO NOT DEPLOY THIS EXPECTING IT TO CLOSE A HOLE.
=================================================================
On 2026-09-20 this was run against the live bundle on 181 and reported
NOT NEEDED. The hole it was written for is ALREADY CLOSED in production and has
been since 9 September 2026. There is nothing on 181 for this patch to change.

This file exists for one reason: the SOURCE still carries the hole, so the next
campaign-api rebuild would put it back. It is a regression guard, not a fix.

Three separate facts, each with its control:

1. THE LIVE BUNDLE IS ALREADY CLEAN. /var/www/prod/campaign-api/dist/src/index.js
   on 181 (md5 b3638aed96c30ddef3a8bd8ba9a29397, 1750721 bytes, mtime
   2026-09-19 14:58) compiles RequireAdmin as:

       const role = req.user?.role;

   The whole bundle contains "x-user-role" exactly ONCE, in Auth.ts. Control for
   that count: "RequireAdmin" appears 16 times in the same file, so the search
   works.

2. IT WAS CLOSED ON 9 SEPTEMBER. Sweeping the 68 dist backups beside the bundle,
   "x-user-role" drops from 2 to 1 between index.js.bak-workday-20260909-143204
   (mtime 2026-09-09 14:26, and its RequireAdmin still reads
   `req.user?.role || req.headers["x-user-role"]`) and
   index.js.bak-scripts-p3p5-20260909-150734 (mtime 2026-09-09 14:38). Positive
   and negative control on both files, so the sweep discriminates.

3. EVEN WITH THE FALLBACK IT WAS NOT A BYPASS, AND THIS IS THE part MY OWN
   EARLIER WRITE-UP GOT WRONG. All three routes that use RequireAdmin mount
   `Auth` in front of it, and Auth does exactly this:

       const role = req.headers["x-user-role"];
       if (!tenantDbName || !company_uuid || !user_uuid || !role) return 401;
       req.user = { company_uuid, user_uuid, role, ... };

   `req.user.role` IS the x-user-role header. So for every route that reaches
   RequireAdmin, the fallback was dead code reading the same byte twice. Removing
   it changes no decision for any caller that can get there. The real trust
   boundary is, and always was, that only default-api may set the x-user-* headers
   - which holds because port 3008 is not reachable from outside 181.

   Proved on 2026-09-20 from 215 (134.119.214.215): TCP connect to
   104.194.8.181:3008 hangs the full 8 s (firewall DROP), while
   104.194.8.181:443 connects in 166 ms - that is the control. `nginx -T` on 181:
   proxy_pass to :3008 = 0, control proxy_pass to :3000 = 4.

SO: hygiene, not a hole. Nobody should read a deploy of this as urgent, and there
is nothing to deploy today anyway.

WHERE THE HOLE STILL LIVES
--------------------------
/home/ucaas/UCAAS/mcm-repos/campaign-api on 215, branch feat/outbound-dialer,
src/middleware/RequireAdmin.ts line 5:

    const role = req.user?.role || (req.headers["x-user-role"] as string);

That file is NOT one of the 24 uncommitted files in that tree - it is clean - but
the tree belongs to another builder mid-flight, so nothing here touches it. The
source twin is docs/security-fixes-20260919/cc5-campaign-api-RequireAdmin.diff,
to be folded in WITH that builder when their branch lands. A rebuild of
campaign-api from that branch today would silently reintroduce the fallback, and
tests/verify-require-admin-header-fallback.sh is what catches that.

THE COMPILED SHAPE
------------------
campaign-api's dist is a single webpack bundle and every module body sits inside
a JavaScript string passed to eval(), so the bytes to match are ESCAPED - a
newline is the two characters \\n, a double quote is \\". This patcher encodes its
anchors the same way webpack did and proves the encoder by requiring the encoded
text to appear exactly once. `node --check` on the bundle does not parse inside
eval(), so --emit-module writes the decoded module out for a real syntax check.

USAGE
    python3 patch_require_admin_header_fallback.py --check <bundle>
    python3 patch_require_admin_header_fallback.py <bundle> [--emit-module <p.js>]

Outcomes, all of them exit 0 except drift:
    ALREADY APPLIED - this patcher's marker is present
    NOT NEEDED      - the bundle already reads only req.user.role (today's case)
    PATCHED         - the fallback was found and removed
    ABORT (exit 1)  - anything else: the bundle has drifted, re-read it
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_REQUIRE_ADMIN_NO_HEADER_V1"
MODULE_TAG = "webpack://mycountrymobile-campaign-api/./src/middleware/RequireAdmin.ts"

REQUIRED_SYMBOLS = {
    "exports.RequireAdmin = RequireAdmin;": "the module's export of the guard",
    "RequireAdmin_1.RequireAdmin": "at least one route mounting the guard",
}

_ESCAPES = {"\\": "\\\\", '"': '\\"', "\n": "\\n", "\r": "\\r", "\t": "\\t"}


def enc(text):
    return "".join(_ESCAPES.get(ch, ch) for ch in text)


def dec(text):
    rev = {"\\": "\\", '"': '"', "n": "\n", "r": "\r", "t": "\t"}
    out = []
    i = 0
    while i < len(text):
        if text[i] == "\\" and i + 1 < len(text) and text[i + 1] in rev:
            out.append(rev[text[i + 1]])
            i += 2
        else:
            out.append(text[i])
            i += 1
    return "".join(out)


VULNERABLE = (
    "const RequireAdmin = (req, res, next) => {\n"
    '    const role = req.user?.role || req.headers["x-user-role"];\n'
)

HARDENED_ALREADY = (
    "const RequireAdmin = (req, res, next) => {\n"
    "    const role = req.user?.role;\n"
)

REPLACEMENT = (
    # The comment deliberately spells the header X-User-role, not in the lower
    # case the code uses, so that counting the literal "x-user-role" across the
    # bundle stays a clean regression check: after this patch it must be 1, and
    # that 1 is Auth.ts. The live bundle's own comment does the same.
    "/* " + MARKER + " - CC-5, 20 September 2026.\n"
    "   The account owner only. Reads req.user.role, which Auth set from the\n"
    "   X-User-role header default-api attaches, and nothing else. It used to fall\n"
    "   back to reading that raw header a second time - a header the caller writes -\n"
    "   so a caller who reached this service WITHOUT going through Auth could have\n"
    "   named their own role. Without Auth in front there is no req.user, and no\n"
    "   user is refused. RequireSupervisor next door is the pattern; do not diverge\n"
    "   from it again. */\n"
    "const RequireAdmin = (req, res, next) => {\n"
    "    const role = req.user?.role;\n"
)

# NOTE ON WHAT THE REPLACEMENT DELIBERATELY DOES NOT DO.
# An earlier draft of this fix wrote
#     const role = String(req.user?.role || "").trim().toUpperCase();
# That was wrong and is corrected here. Upper-casing WIDENS an authorisation
# comparison - a role of "admin" would start passing a gate that refuses it
# today - and widening a check is not an acceptable side effect of removing a
# duplicate header read. The live rows are clean upper-case keys anyway
# (ADMIN, SUB-ADMIN, MANAGER, AGENT), so the loosening would buy nothing and
# could only cost. The replacement is now byte-for-byte the form already
# running on 181, so if this patcher ever has to run it converges on what
# production already had.


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def module_line_index(lines):
    hits = [i for i, l in enumerate(lines) if l.startswith('eval("') and MODULE_TAG in l]
    if len(hits) != 1:
        raise SystemExit(
            "ABORT: expected exactly one bundle line carrying %r, found %d - the "
            "compiled bundle has drifted; re-read it before patching"
            % (MODULE_TAG, len(hits))
        )
    return hits[0]


def emit(path, body):
    path.write_text("(function(exports, __webpack_require__){\n" + body + "\n});\n")
    print("module: %s   (decoded - node --check THIS, not only the bundle)" % path)


def main():
    argv = sys.argv[1:]
    check_only = "--check" in argv
    emit_module = None
    if "--emit-module" in argv:
        j = argv.index("--emit-module")
        if j + 1 >= len(argv):
            raise SystemExit("ABORT: --emit-module needs a path")
        emit_module = pathlib.Path(argv[j + 1])
        del argv[j:j + 2]
    args = [a for a in argv if a != "--check"]
    if not args:
        raise SystemExit(
            "usage: patch_require_admin_header_fallback.py [--check] "
            "[--emit-module <path.js>] <campaign-api/dist/src/index.js>"
        )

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
        if enc(symbol) not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))

    lines = source.split("\n")
    idx = module_line_index(lines)
    body = dec(lines[idx][len('eval("'):-len('");')])

    n_vuln = body.count(VULNERABLE)
    n_hard = body.count(HARDENED_ALREADY)

    if n_vuln == 0 and n_hard == 1:
        print("NOT NEEDED - this bundle's RequireAdmin already reads only req.user.role.")
        print("             The header fallback is not present, so there is nothing to")
        print("             remove. Nothing written, nothing to deploy.")
        print("             Control for that claim, in this same file:")
        print("               x-user-role occurrences: %d (expect 1, in Auth.ts)"
              % source.count("x-user-role"))
        print("               RequireAdmin occurrences: %d (expect >1 - the search works)"
              % source.count("RequireAdmin"))
        if emit_module is not None:
            emit(emit_module, body)
        return 0

    if n_vuln != 1:
        raise SystemExit(
            "ABORT: expected the vulnerable guard exactly once (or the hardened one "
            "exactly once), found vulnerable=%d hardened=%d. The bundle has drifted "
            "or the escaping no longer matches webpack's. Do NOT force it."
            % (n_vuln, n_hard)
        )

    patched_body = body.replace(VULNERABLE, REPLACEMENT, 1)
    if patched_body.count("const RequireAdmin = (req, res, next) =>") != 1:
        raise SystemExit("ABORT: the patched module no longer declares the guard exactly once")
    if 'req.headers["x-user-role"]' in patched_body:
        raise SystemExit("ABORT: the header read survived the replacement")
    if MARKER not in patched_body:
        raise SystemExit("ABORT: the marker did not land")

    new_line = 'eval("' + enc(patched_body) + '");'
    if dec(new_line[len('eval("'):-len('");')]) != patched_body:
        raise SystemExit("ABORT: the module does not round-trip through the escaper")

    lines[idx] = new_line
    patched = "\n".join(lines)
    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")

    if emit_module is not None:
        emit(emit_module, patched_body)

    if check_only:
        print("CHECK ONLY: the header fallback was found exactly once and the patched")
        print("            module round-trips. The patch fits. Nothing written.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_name(path.name + ".bak-requireadmin-" + stamp)
    shutil.copy2(str(path), str(backup))       # backup in the same operation as the rewrite
    path.write_text(patched)
    print("backup: %s" % backup)
    print("PATCHED. new md5: %s" % md5(path))
    return 0


if __name__ == "__main__":
    sys.exit(main())
