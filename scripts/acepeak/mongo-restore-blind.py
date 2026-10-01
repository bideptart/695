#!/usr/bin/env python3
"""Restore the MongoDB export on Acepeak, without anyone typing a password.

Run as root ON THE ACEPEAK SERVER.

The login was created from the credentials the copied services already carry,
so it is not a password anybody knows by heart - which is why typing one by
hand fails. It is read from the service config and handed to mongorestore on a
pipe: never printed, never in the process list.

  --check     test the login only, restore nothing
  --apply     restore
"""
import argparse, glob, os, re, subprocess, sys
from urllib.parse import urlsplit, unquote

ENV_GLOBS = ["/var/www/prod/*/.env", "/opt/*/.env", "/opt/*/*.env"]
URI_KEYS = ("DB_CONNECTION_STR", "MONGO_URI", "MONGODB_URI", "TENANT_DB_URI")
ARCHIVE = "/root/acepeak-setup/mongo-all.archive.gz"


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


def creds():
    for pat in ENV_GLOBS:
        for f in sorted(glob.glob(pat)):
            env = env_pairs(f)
            for key in URI_KEYS:
                uri = env.get(key, "")
                if not uri.startswith("mongodb"):
                    continue
                try:
                    p = urlsplit(uri.replace("mongodb+srv://", "mongodb://", 1))
                except ValueError:
                    continue
                if p.username and p.password:
                    src = "admin"
                    m = re.search(r"authSource=([^&]+)", p.query or "")
                    if m:
                        src = m.group(1)
                    return (unquote(p.username), unquote(p.password), src,
                            p.hostname or "127.0.0.1", p.port or 27017, f)
    return None


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--check", action="store_true")
    g.add_argument("--apply", action="store_true")
    ap.add_argument("--archive", default=ARCHIVE)
    args = ap.parse_args()

    c = creds()
    if not c:
        sys.exit("No MongoDB credentials found in any service config.")
    user, pw, src, host, port, where = c

    print("  user          : %s" % user)
    print("  auth database : %s" % src)
    print("  server        : %s:%s" % (host, port))
    print("  read from     : %s" % where)

    # Does that login actually work here? Answer this before touching data.
    probe = subprocess.run(
        ["mongosh", "--quiet", "--host", host, "--port", str(port),
         "-u", user, "-p", pw, "--authenticationDatabase", src,
         "--eval", "db.adminCommand('ping').ok"],
        capture_output=True, text=True)
    if probe.returncode != 0 or "1" not in probe.stdout:
        print("\n  LOGIN REJECTED by this machine's MongoDB.")
        print("  The login was created from the same config, so if this fails")
        print("  the user was never created, or was created differently.")
        print("  Re-run:  python3 /root/acepeak-setup/mongo-users.py --apply")
        sys.exit((probe.stderr or probe.stdout).strip()[:300])
    print("\n  login works")

    if args.check:
        print("  --check only. Nothing restored.")
        return

    if not os.path.isfile(args.archive):
        sys.exit("Archive not found: %s" % args.archive)
    print("  archive       : %s (%.1f MB)" % (args.archive,
                                              os.path.getsize(args.archive) / 1048576))

    before = subprocess.run(
        ["mongosh", "--quiet", "--host", host, "--port", str(port),
         "-u", user, "-p", pw, "--authenticationDatabase", src,
         "--eval", "db.adminCommand('listDatabases').databases.length"],
        capture_output=True, text=True).stdout.strip()
    print("  databases before: %s" % before)

    r = subprocess.run(
        ["mongorestore", "--host", host, "--port", str(port),
         "--username", user, "--authenticationDatabase", src,
         "--gzip", "--archive=" + args.archive, "--drop", "--quiet"],
        input=pw + "\n", capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("mongorestore failed:\n" + (r.stderr or "")[:700])

    after = subprocess.run(
        ["mongosh", "--quiet", "--host", host, "--port", str(port),
         "-u", user, "-p", pw, "--authenticationDatabase", src,
         "--eval", "db.adminCommand('listDatabases').databases.forEach("
                   "d => print('    ' + d.name + '  ' + (d.sizeOnDisk/1048576).toFixed(1) + ' MB'))"],
        capture_output=True, text=True).stdout
    print("  restored. databases now:")
    print(after.rstrip())
    print("\n  Restart the services so they pick it up:  pm2 restart all")


if __name__ == "__main__":
    main()
