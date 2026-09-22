#!/usr/bin/env python3
"""Prove the redacted replicas differ from the real live bytes only by the placeholder.

    verify-redaction.py <package-dir> <ssh-host>

The live secret is read over ssh into memory. It is never printed, never
written and never put on a command line. Output is paths, lengths, md5s, yes/no.

Exit: 0 all verified, 1 one did not, 2 the secret could not be read.
"""
import hashlib
import os
import subprocess
import sys

TOKEN = b"MCM_REDACTED_INTERNAL_SECRET"
SECRET_MD5 = "4ba642f1fd8a9066e8650db4b23436e9"
SECRET_LEN = 259

# replica path -> the REAL live md5 the patchers pin, recorded before redaction.
REPLICAS = {
    "live-bytes/socket-api/dist/src/index.js": "89a61bd6334946c2bb7cf56c67535df0",
    "live-bytes/20260921-1403/socket-api/dist/src/index.js": "93518945669af4363c6c261adae54400",
    # The third copy, which only the release branch has. Same file as the
    # 14:03 one above, so the same placeholder and the same live md5.
    "../live-bytes-181/20260921T1806Z/var/www/prod/socket-api/dist/src/index.js":
        "93518945669af4363c6c261adae54400",
    # The 22 Sep 11:40 rewrite. Same placeholder, a different live file.
    "../live-bytes-181/20260922T1412Z/var/www/prod/socket-api/dist/src/index.js":
        "f5d4d2f16ec7c518ad6079fb29da4174",
}

REMOTE = r"""sed -n 's/^PRIVATE_CALL_SECRET=//p' /var/www/prod/default-api/.env | head -1 | tr -d '\r\n'"""


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    pkg, host = sys.argv[1], sys.argv[2]
    done = subprocess.run(["ssh", "-o", "BatchMode=yes", host, REMOTE], capture_output=True)
    if done.returncode != 0:
        print("REFUSED: could not read the secret from %s (ssh exit %d)" % (host, done.returncode))
        return 2
    sec = done.stdout.strip().strip(b'"').strip(b"'")
    if hashlib.md5(sec).hexdigest() != SECRET_MD5 or len(sec) != SECRET_LEN:
        print("REFUSED: what %s returned is not the recorded secret (len %d)" % (host, len(sec)))
        return 2
    print("secret read from %s : len %d  md5 %s  (the recorded value)" % (host, len(sec), SECRET_MD5))

    bad = 0
    for rel, live_md5 in sorted(REPLICAS.items()):
        full = os.path.join(pkg, rel)
        print("")
        print("  %s" % rel)
        if not os.path.exists(full):
            print("     NOT PRESENT on this branch - nothing to verify")
            continue
        data = open(full, "rb").read()
        here = hashlib.md5(data).hexdigest()
        n_token = data.count(TOKEN)
        n_secret = data.count(sec)
        print("     bytes                : %d" % len(data))
        print("     redacted replica md5 : %s" % here)
        print("     placeholder present  : %d" % n_token)
        print("     LIVE SECRET present  : %d   (must be 0)" % n_secret)
        if n_secret:
            print("     VERDICT: NO - this replica still carries the live secret")
            bad += 1
            continue
        if n_token != 1:
            print("     VERDICT: NO - expected exactly one placeholder")
            bad += 1
            continue
        start = data.find(TOKEN)
        restored = data[:start] + sec + data[start + SECRET_LEN:]
        got = hashlib.md5(restored).hexdigest()
        print("     with the secret put back: md5 %s" % got)
        print("     pinned REAL live md5    : %s" % live_md5)
        if got == live_md5 and len(restored) == len(data):
            print("     VERDICT: YES - the placeholder is the only difference")
        else:
            print("     VERDICT: NO - something else changed too")
            bad += 1

    # A yes proves nothing unless the same check can say no. Control: a replica
    # with one extra byte must fail.
    print("")
    rel, live_md5 = sorted(REPLICAS.items())[0]
    full = os.path.join(pkg, rel)
    if os.path.exists(full):
        data = open(full, "rb").read() + b"x"
        start = data.find(TOKEN)
        restored = data[:start] + sec + data[start + SECRET_LEN:]
        same = hashlib.md5(restored).hexdigest() == live_md5
        print("  CONTROL: the same check on a deliberately altered copy says %s"
              % ("YES - THE CHECK IS BROKEN" if same else "NO, correctly"))
        if same:
            bad += 1

    print("")
    print("replicas that did not verify: %d" % bad)
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
