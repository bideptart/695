#!/usr/bin/env python3
"""
IDENTITY_STAMP_V1 - stamp requested_by/domain on all seven in-call socket
events, not just call-transfer and rescue call-hangup.

PREPARED 28 Sep 2026. NOT APPLIED. See README.md in this folder.

Usage on the target host (104.131.68.96):
    python3 patch_identity_stamp.py --apply [path-to-index.js]
    python3 patch_identity_stamp.py --rollback <backup-path> [path-to-index.js]

Default path: /opt/mcm-repos/socket-api/dist/src/index.js

The live file is a webpack "eval" devtool bundle: each module's real source
sits inside its own eval("...") call as a JSON-escaped string. This script
finds the exact module (by a string only that module contains), decodes it
with the same rules JS itself uses (json.loads on top of the same quote
boundary), edits the decoded source, re-encodes it the same way, and splices
it back - so everything outside that one module is untouched byte-for-byte,
and the result is verified with `node --check` before it is written.
"""
import json
import subprocess
import sys
import shutil
import time

DEFAULT_PATH = "/opt/mcm-repos/socket-api/dist/src/index.js"
# NOTE if re-deriving this by hand: the module has a SECOND, unrelated
# `for (let event of [...])` dispatcher earlier in the same file, for
# chat/NATS events - it does not contain "add-call-conf". find_eval_string_span
# already disambiguates correctly by searching decoded content for this exact
# anchor, but a hand extraction that just greps for "for (let event of" will
# find the wrong block first. An independent audit (28 Sep 2026) hit exactly
# this and caught it with a syntax check before trusting it - worth knowing
# rather than re-discovering.
ANCHOR_MODULE = "add-call-conf"
ANCHOR_INSERT = "                    data.type = event;\n                    /* MCM_RESCUE_PIN:"
MARKER = "MCM_IDENTITY_STAMP"

REPLACEMENT = '''                    data.type = event;
                    /* MCM_IDENTITY_STAMP: every in-call verb needs the caller's
                       verified identity so a tenant gate downstream (esl-manager, CA-B10)
                       has something to compare - before this, five of seven arrived with
                       no requested_by/domain at all. Same source of truth as the two that
                       already had it (the verified token on this socket), not a second
                       path. Additive only: the two blocks below still run afterwards and
                       may refine these same fields for their own purposes (call-transfer's
                       extension check, the rescue supervisor fields) - this only
                       guarantees every non-presence event carries them first. */
                    if (event !== "presence") {
                        const identityUser = (socket === null || socket === void 0 ? void 0 : socket.user) || {};
                        data.domain = String(identityUser.domain || "").trim();
                        data.requested_by = identityUser.uuid || identityUser.user_uuid || identityUser.userUuid || "";
                    }
                    /* MCM_RESCUE_PIN:'''


def find_eval_string_span(raw, anchor):
    search_from = 0
    while True:
        i = raw.find('eval("', search_from)
        if i == -1:
            raise ValueError(f"no eval(\"...\") call contains {anchor!r} - wrong file, or the bundle changed shape")
        content_start = i + len('eval("')
        j = content_start
        while True:
            if raw[j] == '\\':
                j += 2
                continue
            if raw[j] == '"':
                break
            j += 1
        content_end = j
        try:
            decoded = json.loads('"' + raw[content_start:content_end] + '"')
        except Exception:
            decoded = None
        if decoded is not None and anchor in decoded:
            return content_start, content_end, decoded
        search_from = content_end + 1


def node_check(path):
    # Node's --check refuses on file extension alone (ERR_UNKNOWN_FILE_EXTENSION)
    # before it ever looks at syntax. The real deploy path always ends in .js, so
    # this never fires there - but a test copy named e.g. index.js.apply-target
    # (as the independent audit's did) would falsely report a syntax problem that
    # isn't one. Check the CONTENT via a guaranteed .js-suffixed copy instead of
    # trusting the caller's filename.
    check_path = path
    tmp = None
    if not path.endswith(".js"):
        tmp = f"/tmp/_identity_stamp_nodecheck_{int(time.time() * 1000)}.js"
        shutil.copy2(path, tmp)
        check_path = tmp
    try:
        r = subprocess.run(["node", "--check", check_path], capture_output=True, text=True)
        if r.returncode != 0:
            raise RuntimeError(f"node --check failed on {path}:\n{r.stderr}")
    finally:
        if tmp:
            import os
            os.remove(tmp)


def do_apply(path):
    raw = open(path, "r", encoding="utf-8").read()
    cs, ce, decoded = find_eval_string_span(raw, ANCHOR_MODULE)

    if MARKER in decoded:
        print(f"REFUSING: {path} already carries {MARKER} - already applied?", file=sys.stderr)
        sys.exit(1)
    count = decoded.count(ANCHOR_INSERT)
    if count != 1:
        print(f"REFUSING: expected exactly 1 occurrence of the anchor, found {count} - "
              f"the file has drifted since this patch was written. Re-derive it.", file=sys.stderr)
        sys.exit(1)

    patched_decoded = decoded.replace(ANCHOR_INSERT, REPLACEMENT)

    tmp_module = f"/tmp/_identity_stamp_patched_module_{int(time.time())}.js"
    open(tmp_module, "w", encoding="utf-8").write(patched_decoded)
    node_check(tmp_module)  # the module body alone must still be valid JS

    patched_escaped = json.dumps(patched_decoded)[1:-1]
    patched_raw = raw[:cs] + patched_escaped + raw[ce:]

    assert raw[:cs] == patched_raw[:cs]
    tail_len = len(raw) - ce
    assert raw[ce:] == patched_raw[len(patched_raw) - tail_len:]

    tmp_full = f"/tmp/_identity_stamp_patched_full_{int(time.time())}.js"
    open(tmp_full, "w", encoding="utf-8").write(patched_raw)
    node_check(tmp_full)  # the whole bundle must still be valid JS

    stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    backup = f"{path}.bak-identity-stamp-{stamp}"
    shutil.copy2(path, backup)
    print(f"backed up: {path} -> {backup}")

    shutil.move(tmp_full, path)
    node_check(path)
    print(f"installed: patched {path}")
    print(f"rollback: python3 {sys.argv[0]} --rollback {backup} {path}")


def do_rollback(backup, path):
    import os
    if not os.path.isfile(backup):
        print(f"REFUSING: {backup} does not exist", file=sys.stderr)
        sys.exit(1)
    stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    shutil.copy2(path, f"{path}.superseded-{stamp}")
    shutil.copy2(backup, path)
    node_check(path)
    print(f"restored {backup} -> {path}, syntax OK")


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        sys.exit(1)
    if args[0] == "--apply":
        path = args[1] if len(args) > 1 else DEFAULT_PATH
        do_apply(path)
    elif args[0] == "--rollback":
        if len(args) < 2:
            print("usage: --rollback <backup-path> [path-to-index.js]", file=sys.stderr)
            sys.exit(1)
        backup = args[1]
        path = args[2] if len(args) > 2 else DEFAULT_PATH
        do_rollback(backup, path)
    else:
        print(__doc__)
        sys.exit(1)
