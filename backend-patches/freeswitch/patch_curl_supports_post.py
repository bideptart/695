"""Let the switch's HTTP helper actually send a POST body.

THE BUG. callcenter-queue.lua reports what happened on a call with

    curl(url, "POST", payload)

but the helper only ever accepted a URL:

    function curl(cmd)
        local curlcmd = "<curl> -H '<auth>' '" .. cmd .. "'"

The second and third arguments were silently discarded, so every report went
out as a bare GET with no body. The routing service received them empty and
said so in its own log:

    "msg": "agent update with nobody named", "action": "handled", "method": "GET"

Nothing was ever recorded. That is why talk_time was zero on all 114 agents and
no-answer counts never moved - and therefore why "agent with least talk time"
and "agent with fewest calls" both quietly behaved like top-down: every agent
tied on zero and the sort fell through to the configured order.

BACKWARD COMPATIBLE BY CONSTRUCTION. Every other caller in these scripts -
fifteen of them, across functions.lua and ai.lua - passes a URL and nothing
else. With no method they take the same GET branch as before.

THE EXISTING COMMAND PREFIX IS PRESERVED, NEVER REWRITTEN. It carries an
Authorization header with a real credential, so this script matches it with a
pattern and copies it through rather than restating it. That keeps the secret
out of this repository, and means the patch still applies if the token is
rotated.

Applied to /etc/freeswitch/scripts/functions.lua, the copy actually loaded -
the live log shows it invoking /etc/freeswitch/scripts/curl, the local wrapper
only this copy names. A second, stale copy at /etc/freeswitch/functions.lua
uses /usr/bin/curl and is deliberately left alone: changing a file nothing
loads is risk without benefit.
"""

import io
import re
import sys

TARGET_DEFAULT = "/etc/freeswitch/scripts/functions.lua"

# Captures the whole command prefix - binary, flags and auth header - without
# this file ever needing to contain it.
OLD_RE = re.compile(
    r'function curl\(cmd\)\n'
    r'[ \t]*local curlcmd = "(?P<prefix>.*?)\'" \.\. cmd \.\. "\'";\n'
)

NEW_TEMPLATE = '''function curl(cmd, method, payload)
    -- method and payload are optional. Without them this behaves exactly as it
    -- always did, which is what keeps the fifteen single-argument callers in
    -- this file and ai.lua working untouched.
    local base = "{prefix_trimmed}";
    local verb = method and string.upper(tostring(method)) or "GET";
    local curlcmd;
    if verb ~= "GET" then
        curlcmd = base .. " -X " .. verb .. " -H 'Content-Type: application/json'";
        if payload and payload ~= "" then
            -- Single quotes inside the JSON would close the shell quoting and
            -- change the command, so each one is escaped the POSIX way:
            -- end the quoted run, emit a literal quote, start a new run.
            local safe = (tostring(payload):gsub("'", "'\\\\''"));
            curlcmd = curlcmd .. " --data-binary '" .. safe .. "'";
        end
        curlcmd = curlcmd .. " '" .. cmd .. "'";
    else
        curlcmd = base .. " '" .. cmd .. "'";
    end
'''


def main() -> None:
    target = sys.argv[1] if len(sys.argv) > 1 else TARGET_DEFAULT
    text = io.open(target, encoding="utf-8", errors="surrogateescape").read()

    if "function curl(cmd, method, payload)" in text:
        raise SystemExit("already applied")

    matches = list(OLD_RE.finditer(text))
    if len(matches) != 1:
        raise SystemExit("curl definition matched %d times, expected 1" % len(matches))

    prefix = matches[0].group("prefix").rstrip()
    # -s so curl's progress meter stays off stderr now that it is also being
    # used for POSTs. Inserted after the binary rather than appended, because
    # the rest of the prefix is the caller's own auth header and is copied
    # through untouched.
    head, _, tail = prefix.partition(" ")
    if " -s " not in prefix and not prefix.startswith(head + " -s"):
        prefix = head + " -s" + ((" " + tail) if tail else "")
    replacement = NEW_TEMPLATE.format(prefix_trimmed=prefix)

    text = text[: matches[0].start()] + replacement + text[matches[0].end() :]
    io.open(target, "w", encoding="utf-8", errors="surrogateescape").write(text)
    print("patched %s (existing auth header preserved)" % target)


if __name__ == "__main__":
    main()
