#!/usr/bin/env python3
"""Create the MongoDB logins the copied services already expect.

Run as root ON THE ACEPEAK SERVER.

The services carry their MongoDB connection details from the machine they were
copied from, but this machine's MongoDB has no such login, so every one of them
fails with "Authentication failed".

This reads those details out of the service config, creates matching logins
here, and prints user names only - never a password.

  --dry-run   report what it found, change nothing
  --apply     create the logins
"""
import argparse, glob, json, os, re, subprocess, sys
from urllib.parse import urlsplit, unquote

ENV_GLOBS = ["/var/www/prod/*/.env", "/opt/*/.env", "/opt/*/*.env"]
URI_KEYS = ("DB_CONNECTION_STR", "MONGO_URI", "MONGODB_URI", "TENANT_DB_URI")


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


def creds_from_uri(uri):
    """(user, password, authSource) from a mongodb:// URI, or None."""
    if not uri or not uri.startswith("mongodb"):
        return None
    try:
        parts = urlsplit(uri.replace("mongodb+srv://", "mongodb://", 1))
    except ValueError:
        return None
    if not parts.username or not parts.password:
        return None
    src = "admin"
    m = re.search(r"authSource=([^&]+)", parts.query or "")
    if m:
        src = m.group(1)
    return unquote(parts.username), unquote(parts.password), src


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    files = []
    for pat in ENV_GLOBS:
        files.extend(sorted(glob.glob(pat)))

    found = {}          # user -> (password, authSource)
    seen_in = {}        # user -> [service, ...]
    for f in files:
        service = os.path.basename(os.path.dirname(f))
        env = env_pairs(f)
        for key in URI_KEYS:
            c = creds_from_uri(env.get(key, ""))
            if c:
                found.setdefault(c[0], (c[1], c[2]))
                seen_in.setdefault(c[0], []).append(service)
        u, p = env.get("TENANT_DB_USERNAME"), env.get("TENANT_DB_PASSWORD")
        if u and p:
            found.setdefault(u, (p, env.get("TENANT_DB_AUTH_SOURCE", "admin")))
            seen_in.setdefault(u, []).append(service)

    print("=" * 62)
    print("MongoDB logins  -  %s" % ("APPLY" if args.apply else "DRY RUN"))
    print("=" * 62)
    if not found:
        sys.exit("\nNo MongoDB credentials found in any service config.")

    for u in sorted(found):
        print("  user %-20s wanted by: %s" % (u, ", ".join(sorted(set(seen_in[u])))))

    if not args.apply:
        print("\nDRY RUN. Nothing created.")
        return

    for u, (pw, src) in found.items():
        # Roles are broad because the platform makes a database per tenant.
        js = ("db = db.getSiblingDB(%s);"
              "try { db.dropUser(%s); } catch (e) {}"
              "db.createUser({user: %s, pwd: %s, roles:["
              "{role:'root',db:'admin'},"
              "{role:'readWriteAnyDatabase',db:'admin'},"
              "{role:'dbAdminAnyDatabase',db:'admin'}]});"
              % (json.dumps(src), json.dumps(u), json.dumps(u), json.dumps(pw)))
        r = subprocess.run(["mongosh", "--quiet", "--eval", js],
                           capture_output=True, text=True)
        ok = r.returncode == 0
        print("  %-20s %s" % (u, "created" if ok else "FAILED: " + r.stderr.strip()[:120]))
        if not ok:
            sys.exit(1)

    print("\nLogins created. MongoDB still has NO data - the export from the")
    print("source machine is a separate step and still outstanding.")


if __name__ == "__main__":
    main()
