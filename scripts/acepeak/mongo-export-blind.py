#!/usr/bin/env python3
"""Export MongoDB from the source machine, without anyone typing a password.

Run as root ON THE SOURCE BACKEND (104.131.68.96). Read only - nothing on that
machine is changed.

The password is already in that machine's own service config, because that is
what the services use to connect. So it is read from there and handed to
mongodump on a pipe. It is never printed, never written to a file, and never
appears in the process list.

Runs at lowest priority so it cannot disturb live calls.

  --dry-run   say what it found, export nothing
  --apply     take the export
"""
import argparse, glob, os, subprocess, sys, re
from urllib.parse import urlsplit, unquote

ENV_GLOBS = ["/var/www/prod/*/.env", "/opt/*/.env", "/opt/*/*.env"]
URI_KEYS = ("DB_CONNECTION_STR", "MONGO_URI", "MONGODB_URI", "TENANT_DB_URI")
OUT_DIR = "/root/acepeak-export"


def env_pairs(path):
    out = {}
    try:
        text = open(path, encoding="utf-8", errors="surrogateescape").read()
    except OSError:
        return out
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, _, v = s.partition("=")
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
            v = v[1:-1]
        out[k.strip()] = v
    return out


def creds(uri):
    if not uri or not uri.startswith("mongodb"):
        return None
    try:
        p = urlsplit(uri.replace("mongodb+srv://", "mongodb://", 1))
    except ValueError:
        return None
    if not p.username or not p.password:
        return None
    src = "admin"
    m = re.search(r"authSource=([^&]+)", p.query or "")
    if m:
        src = m.group(1)
    host = p.hostname or "127.0.0.1"
    port = p.port or 27017
    return unquote(p.username), unquote(p.password), src, host, port


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    files = []
    for pat in ENV_GLOBS:
        files.extend(sorted(glob.glob(pat)))

    found = None
    where = []
    for f in files:
        env = env_pairs(f)
        for key in URI_KEYS:
            c = creds(env.get(key, ""))
            if c:
                where.append(os.path.basename(os.path.dirname(f)))
                if found is None:
                    found = c
    if not found:
        sys.exit("No MongoDB connection details found in any service config.")

    user, pw, src, host, port = found
    print("=" * 60)
    print("MongoDB export  -  %s" % ("APPLY" if args.apply else "DRY RUN"))
    print("=" * 60)
    print("  user          : %s" % user)
    print("  auth database : %s" % src)
    print("  server        : %s:%s" % (host, port))
    print("  taken from    : %d service configs" % len(where))

    if args.dry_run:
        print("\nDRY RUN. Nothing exported.")
        return

    os.makedirs(OUT_DIR, exist_ok=True)
    archive = os.path.join(OUT_DIR, "mongo-all.archive.gz")
    cmd = ["nice", "-n", "19", "ionice", "-c3", "mongodump",
           "--host", host, "--port", str(port),
           "--username", user, "--authenticationDatabase", src,
           "--quiet", "--gzip", "--archive=" + archive]
    # Password on stdin, so it never reaches the process list.
    r = subprocess.run(cmd, input=pw + "\n", capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("mongodump failed:\n" + (r.stderr or "")[:600])

    size = os.path.getsize(archive)
    print("\n  written: %s  (%.1f MB)" % (archive, size / 1048576))
    if size < 1024:
        print("  WARNING: that is suspiciously small - check before trusting it.")


if __name__ == "__main__":
    main()
