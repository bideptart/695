#!/usr/bin/env python3
"""Is a fresh build of a service the same code as the build that is running?

    python3 bundle_same.py prod <built index.js> <running index.js>
    python3 bundle_same.py eval <built index.js> <running index.js>

`prod`: webpack production bundles (esl-manager). Module numbers depend on the
directory the build ran in, so modules are compared with their numbers masked;
the bootstrap that names the entry module is allowed to differ.
`eval`: webpack development bundles (socket-api), one eval("...") per module,
compared module by module.

Exit 0 when the code is the same, 1 (with the differing modules) when not.
Used before replacing a running build, so a change made to the build alone -
with no source behind it - is never silently thrown away.
"""
import collections
import json
import re
import sys


def prod_modules(path):
    text = open(path).read()
    parts = re.split(r'(?<=[{,])(\d{1,4}):(?=function\(|\(e|e=>|\(\)=>|\(e,n)', text)
    bodies = parts[2::2]
    return collections.Counter(re.sub(r"\b\d{1,4}\b", "N", body) for body in bodies)


def eval_modules(path):
    text = open(path).read()
    out = {}
    for match in re.finditer(r'eval\("', text):
        start = i = match.end()
        while text[i] != '"':
            i += 2 if text[i] == "\\" else 1
        code = json.loads('"' + text[start:i] + '"')
        name = re.search(r"sourceURL=webpack://[^/]*/(\S+)", code)
        out[name.group(1) if name else str(len(out))] = code
    return out


def main():
    if len(sys.argv) != 4 or sys.argv[1] not in ("prod", "eval"):
        raise SystemExit(__doc__)
    kind, built, running = sys.argv[1:]
    if kind == "prod":
        a, b = prod_modules(built), prod_modules(running)
        only_built, only_running = a - b, b - a
        # The bootstrap names the entry module by number: allow that one.
        if sum(only_built.values()) <= 1 and sum(only_running.values()) <= 1 and sum(a.values()) == sum(b.values()):
            print(f"same code ({sum(a.values())} modules)")
            return
        print(f"DIFFERENT: {sum(only_built.values())} module(s) only in the new build, "
              f"{sum(only_running.values())} only in the running one")
        sys.exit(1)
    a, b = eval_modules(built), eval_modules(running)
    differing = [name for name in sorted(set(a) | set(b)) if a.get(name) != b.get(name)]
    if not differing:
        print(f"same code ({len(a)} modules)")
        return
    print("DIFFERENT: " + ", ".join(differing))
    sys.exit(1)


if __name__ == "__main__":
    main()
