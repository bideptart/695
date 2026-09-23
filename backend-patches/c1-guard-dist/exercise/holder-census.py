#!/usr/bin/env python3
"""Count every file on a host that holds the internal service credential.

COUNTS ONLY. The value is loaded into memory from the canonical holder, is
never printed, never written to disk, never passed on a command line and never
put into a log. The only output is paths, counts and a verdict.

The re-audit's method, adopted here so the rotation can be re-checked at any
time by anyone. The earlier checklist used a TOKEN REGEX and found 53 files.
This does a RAW SUBSTRING scan and finds 72, because a regex cannot see the
value inside a compiled bundle, inside a .bak copy of one, or inside a log
line that a service printed.

THE CONTROL IS NOT OPTIONAL. The canonical holder,
/var/www/prod/default-api/.env, must be in the result. If it is not, the scan
is broken and its zero means nothing; this script exits 2 and says so.

Run it ON 181, over ssh, reading nothing back but numbers:

    ssh mcm-api-new 'python3 -' < exercise/holder-census.py

After phase 3 of the rotation, run it again. The 72 must fall to the live
holders only, and the two pm2 log files must be EMPTY of the new value - if
they are not, whatever prints it was not fixed and the rotation has already
leaked. See ../README.md section 8.

Exit 0 the scan ran and the control passed, 2 the control failed.
"""

import os
import sys

CANONICAL = "/var/www/prod/default-api/.env"
KEY = "PRIVATE_CALL_SECRET"

ROOTS = ["/var/www", "/opt", "/etc", "/root", "/home", "/srv", "/usr/local"]
SKIP_DIRS = {"/proc", "/sys", "/dev", "/run", "node_modules", ".git", "__pycache__"}
MAX_BYTES = 64 * 1024 * 1024


def load_secret():
    try:
        with open(CANONICAL, encoding="utf8", errors="replace") as fh:
            for line in fh:
                if line.startswith(KEY + "="):
                    return line.split("=", 1)[1].strip().strip('"').strip("'")
    except OSError as err:
        print("REFUSED: cannot read the canonical holder: %s" % err)
    return ""


def main():
    secret = load_secret()
    if not secret:
        print("REFUSED: no value loaded from %s. Nothing was scanned." % CANONICAL)
        return 2
    print("loaded from %s, length %d. The value is never printed." % (CANONICAL, len(secret)))

    needle = secret.encode("utf8", "replace")
    scanned = oversized = unreadable = 0
    holders = []
    for root in ROOTS:
        for base, dirs, files in os.walk(root, followlinks=False):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS
                       and os.path.join(base, d) not in SKIP_DIRS]
            for name in files:
                path = os.path.join(base, name)
                try:
                    if os.path.islink(path) or not os.path.isfile(path):
                        continue
                    size = os.path.getsize(path)
                except OSError:
                    unreadable += 1
                    continue
                if size > MAX_BYTES:
                    oversized += 1
                    continue
                scanned += 1
                try:
                    with open(path, "rb") as fh:
                        if needle in fh.read():
                            holders.append((path, os.stat(path).st_mode & 0o777, size))
                except OSError:
                    unreadable += 1

    print("scanned %d files, %d oversized skipped, %d unreadable" % (scanned, oversized, unreadable))

    # THE CONTROL. A list that does not contain the file the value was read
    # from is a list from a broken reader.
    found_canonical = any(p == CANONICAL for p, _m, _s in holders)
    print("CONTROL  the canonical holder is in the result: %s" % found_canonical)
    if not found_canonical:
        print("REFUSED: the control failed. This count means nothing.")
        return 2

    # A negative control too: a string of the same length that is not the value.
    fake = ("z" * len(secret)).encode()
    fake_hits = 0
    for path, _m, _s in holders:
        try:
            with open(path, "rb") as fh:
                if fake in fh.read():
                    fake_hits += 1
        except OSError:
            pass
    print("CONTROL  a same-length string that is NOT the value is in %d of them" % fake_hits)

    print("")
    print("HOLDERS: %d" % len(holders))
    classes = {}
    for path, mode, size in sorted(holders):
        if "/.pm2/logs/" in path:
            cls = "pm2 LOG (world-readable if mode is 644)"
        elif path.endswith(".env") or ".env." in os.path.basename(path):
            cls = "env file or env backup"
        elif ".bak" in path:
            cls = "backup copy of a patched file"
        elif path.endswith(".js"):
            cls = "compiled bundle"
        elif path.endswith(".lua"):
            cls = "switch script"
        else:
            cls = "other"
        classes.setdefault(cls, []).append((path, mode, size))
    for cls in sorted(classes):
        print("  %-45s %d" % (cls, len(classes[cls])))
    print("")
    for cls in sorted(classes):
        print("  == %s" % cls)
        for path, mode, size in classes[cls]:
            print("     %-72s mode %03o  %d bytes" % (path, mode, size))

    print("")
    print("NOT CHECKED BY THIS SCRIPT and it must be checked by the owner:")
    print("  142.93.121.121 - the project's notes say it shares APIs with this host.")
    print("  This script was not run there, by instruction. Its holders are UNKNOWN.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
