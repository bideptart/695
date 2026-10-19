#!/usr/bin/env python3
"""MCM_MONITOR_RESTORE_V1 (socket part) - socket-api's "call-monitor" handler
takes the tenant and the supervisor ONLY from the verified token.

Today (/var/www/prod/socket-api/dist/src/index.js, webpack "eval" bundle):
    if (trustedDomain) data.domain = trustedDomain;
    if (trustedExtension) data.supervisor_extension = trustedExtension;
so a token WITHOUT a domain or extension (the internal "transcribe" socket, or
any user record lacking them) lets the browser's own `domain` /
`supervisor_extension` through. After this patch such a socket is answered
{ok:false, status:422} and nothing is published; the browser's `endpoint` and
`fsServer` are dropped too (esl-manager ignores them anyway). Nothing else in
the handler changes: call_uuid / target_uuid / agent_extension / code / mode /
require_held still pass through untouched.

The handler lives inside an eval("...") string, so the anchor and the
replacement are written in that string's escaped form (\\n, \\").

Usage: patch_socket_monitor.py <dist/src/index.js> --check|--apply|--revert
"""
import sys

MARK = "MCM_MONITOR_RESTORE_V1"
NL = "\\n"          # a newline inside the eval string
Q = '\\"'           # a double quote inside the eval string

ANCHOR = (
    "            if (trustedDomain)" + NL
    + "                data.domain = trustedDomain;" + NL
    + "            if (trustedExtension)" + NL
    + "                data.supervisor_extension = trustedExtension;" + NL
)
HANDLER = "socket.on(" + Q + "call-monitor" + Q

REPLACEMENT = (
    "            /* " + MARK + ": the tenant and the supervisor come from the token only. */" + NL
    + "            if (!trustedDomain || !trustedExtension) {" + NL
    + "                console.warn(" + Q + "[call-monitor] refused: the token has no domain/extension" + Q + ");" + NL
    + "                if (typeof callback === " + Q + "function" + Q + ")" + NL
    + "                    callback({ status: 422, ok: false, error: " + Q
    + "Your sign-in has no phone extension, so it cannot monitor calls." + Q + " });" + NL
    + "                return;" + NL
    + "            }" + NL
    + "            data.domain = trustedDomain;" + NL
    + "            data.supervisor_extension = trustedExtension;" + NL
    + "            delete data.endpoint;" + NL
    + "            delete data.fsServer;" + NL
    + "            /* " + MARK + "_END */" + NL
)


def check(text):
    problems = []
    if text.count(ANCHOR) != 1:
        problems.append("anchor found %d times (need 1)" % text.count(ANCHOR))
    if text.count(HANDLER) != 1:
        problems.append("call-monitor handler found %d times (need 1)" % text.count(HANDLER))
    if not problems:
        h, a = text.find(HANDLER), text.find(ANCHOR)
        if not (0 < a - h < 1200):
            problems.append("the anchor is not inside the call-monitor handler")
    return problems


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        raise SystemExit(__doc__)
    path, mode = sys.argv[1], sys.argv[2]
    text = open(path, encoding="utf-8").read()
    if mode == "--revert":
        if text.count(REPLACEMENT) != 1:
            raise SystemExit("refusing: the %s block is not there exactly once" % MARK)
        out = text.replace(REPLACEMENT, ANCHOR, 1)
        if MARK in out:
            raise SystemExit("refusing: %s still present after the revert" % MARK)
        open(path, "w", encoding="utf-8").write(out)
        print("reverted: the call-monitor handler is back to the original")
        return
    if MARK in text:
        if mode == "--check":
            print("already patched (%s present)" % MARK)
            return
        raise SystemExit("refusing: %s is already in this file" % MARK)
    problems = check(text)
    if mode == "--check":
        if problems:
            print("WOULD REFUSE:\n  " + "\n  ".join(problems))
            sys.exit(1)
        print("call-monitor handler found; would replace the 4 fallback lines")
        return
    if problems:
        raise SystemExit("refusing:\n  " + "\n  ".join(problems))
    open(path, "w", encoding="utf-8").write(text.replace(ANCHOR, REPLACEMENT, 1))
    print("patched: call-monitor takes domain/extension from the token only")


if __name__ == "__main__":
    main()
