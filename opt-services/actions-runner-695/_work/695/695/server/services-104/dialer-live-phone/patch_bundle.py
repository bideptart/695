#!/usr/bin/env python3
"""MCM_DIALER_LIVE_PHONE_V1 - patch campaign-api's bundle so the dialer counts
an agent as free only when a phone of theirs is registered on the switch.

    python3 patch_bundle.py <bundle> <helper-path> --check   # say what would change
    python3 patch_bundle.py <bundle> <helper-path> --apply   # write it

The bundle is webpack's "eval" output: each module's code is a JSON-like string
inside eval("..."), so the anchors below are written exactly as they appear in
the file (backslash-n and backslash-quote included). Two insertions, both in
DialerEngine.loadAgents:

  1. after the reservations lookup, ask once per tick which phones are live
  2. in the duty rules, right after "no live browser session -> offline":
     no registered phone -> offline

Each anchor must occur exactly once or nothing is written. After patching, the
DialerEngine module string is decoded and compiled by Node to prove it parses.
"""
import json
import subprocess
import sys

MARK = "MCM_DIALER_LIVE_PHONE_V1"

ANCHOR_A = r'const holds = await this.liveReservations(rows.map((row) => clean(row?.name)).filter(Boolean));\n        return rows.map((row) => {'
ANCHOR_B = r'else if (userUuid && !onlineByUser.get(userUuid))\n                duty = \"offline\";'


def patched(text, helper):
    req = "require('" + helper + "')"
    new_a = (
        r'const holds = await this.liveReservations(rows.map((row) => clean(row?.name)).filter(Boolean));'
        r'\n        /* ' + MARK + r': which agents have a phone registered on the switch (null = could not ask). */'
        r'\n        const mcmLivePhones = await ' + req + r'.livePhones();'
        r'\n        return rows.map((row) => {'
    )
    new_b = (
        ANCHOR_B
        + r'\n            else if (!' + req + r'.hasLivePhone(mcmLivePhones, clean(row?.name)))'
        + r'\n                duty = \"offline\";'
    )
    return text.replace(ANCHOR_A, new_a, 1).replace(ANCHOR_B, new_b, 1)


def module_compiles(text):
    """Decode the eval string that holds DialerEngine and compile it with Node."""
    at = text.find(MARK)
    start = text.rfind('eval("', 0, at)
    if start < 0:
        return False, "could not find the module's eval string"
    i = start + len('eval(')
    # walk the JS string literal to its closing quote
    j = i + 1
    while j < len(text):
        if text[j] == '\\':
            j += 2
            continue
        if text[j] == '"':
            break
        j += 1
    try:
        code = json.loads(text[i:j + 1])
    except ValueError as err:
        return False, "module string is not decodable: %s" % err
    probe = "new (require('vm').Script)(require('fs').readFileSync(0,'utf8'))"
    res = subprocess.run(["node", "-e", probe], input=code, capture_output=True, text=True)
    return res.returncode == 0, (res.stderr or "").strip()[:400]


def main():
    if len(sys.argv) != 4 or sys.argv[3] not in ("--check", "--apply"):
        print(__doc__)
        return 2
    bundle, helper, mode = sys.argv[1], sys.argv[2], sys.argv[3]
    text = open(bundle, encoding="utf-8").read()
    if MARK in text:
        print("already patched (%s present)" % MARK)
        return 0
    for name, anchor in (("A (reservations lookup)", ANCHOR_A), ("B (duty rules)", ANCHOR_B)):
        n = text.count(anchor)
        if n != 1:
            print("STOPPING: anchor %s found %d times, expected 1 - the bundle is not the one this patch was written for" % (name, n))
            return 1
    new = patched(text, helper)
    ok, err = module_compiles(new)
    if not ok:
        print("STOPPING: the patched DialerEngine module does not compile: " + err)
        return 1
    if mode == "--check":
        print("would patch %s: 2 insertions, patched module compiles" % bundle)
        return 0
    with open(bundle, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (2 insertions, module compiles)" % bundle)
    return 0


if __name__ == "__main__":
    sys.exit(main())
