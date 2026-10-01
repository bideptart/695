#!/usr/bin/env python3
"""Point every connection string at THIS machine.

Run as root ON THE ACEPEAK SERVER.

The independence audit found MongoDB and MySQL connection strings in the /opt
services still addressing the other provider's MANAGED cloud databases. Those
are their live production stores, not copies.

Handles both shapes:
    mongodb://user:pass@host:port/db
    user:pass@tcp(host:port)/db          (Go style, used by MYSQL_DSN)

Rewrites only the HOST. Usernames and passwords are left exactly as they are
and are never printed.

  --dry-run / --apply
"""
import argparse, glob, os, re, shutil, sys, time

CONFIG_GLOBS = ["/var/www/prod/*/.env", "/opt/*/.env", "/opt/*/*.env"]
KEYS = ("MONGODB_URI", "MONGO_URI", "DB_CONNECTION_STR", "MYSQL_DSN", "TENANT_DB_URI")
LOCAL_MYSQL = "127.0.0.1:3306"
LOCAL_MONGO = "127.0.0.1:27017"
LOCAL_OK = ("127.0.0.1", "localhost", "::1")
BACKUP_ROOT = "/root/acepeak-setup"


def is_local(host):
    return host.split(":")[0] in LOCAL_OK


def rewrite(value):
    """Return (new_value, old_host) or (None, None) if nothing to change."""
    m = re.search(r"@tcp\(([^)]+)\)", value)
    if m:
        host = m.group(1)
        if is_local(host):
            return None, None
        new = value.replace("@tcp(%s)" % host, "@tcp(%s)" % LOCAL_MYSQL)
        new = re.sub(r"[?&]tls=[^&]*", "", new)
        return new, host
    m = re.match(r"^(mongodb(?:\+srv)?://)([^@]*@)?([^/?]+)(.*)$", value, re.I)
    if m:
        scheme, cred, host, rest = m.group(1), m.group(2) or "", m.group(3), m.group(4)
        if all(is_local(h) for h in host.split(",")):
            return None, None
        new = scheme + cred + LOCAL_MONGO + rest
        # A local server has no TLS certificate for a cloud name.
        new = re.sub(r"[?&]tls=true", "", new, flags=re.I)
        new = re.sub(r"[?&]ssl=true", "", new, flags=re.I)
        return new, host
    return None, None


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    files = []
    for pat in CONFIG_GLOBS:
        files.extend(sorted(glob.glob(pat)))
    print("  settings files read: %d" % len(files))

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = os.path.join(BACKUP_ROOT, "all-local-" + stamp)
    changed = 0

    print("\n--- connection strings addressing another machine ---")
    for f in files:
        try:
            text = open(f, encoding="utf-8", errors="surrogateescape").read()
        except OSError:
            continue
        out = text
        touched = []
        for key in KEYS:
            for m in re.finditer(r"(?m)^(\s*%s\s*=\s*)(.*)$" % re.escape(key), out):
                val = m.group(2).strip()
                q = ""
                if len(val) >= 2 and val[0] == val[-1] and val[0] in "\"'":
                    q, val = val[0], val[1:-1]
                new, old_host = rewrite(val)
                if not new:
                    continue
                out = out[:m.start(2)] + q + new + q + out[m.end(2):]
                touched.append((key, old_host))
                break
        if touched:
            changed += 1
            for key, old in touched:
                print("    %-44s %-18s %s -> local" % (f, key, old))
            if args.apply:
                dest = os.path.join(backup, f.lstrip("/"))
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                shutil.copy2(f, dest)
                with open(f, "w", encoding="utf-8", errors="surrogateescape") as fh:
                    fh.write(out)
                os.chmod(f, 0o600)

    if not changed:
        print("    none - every connection string already addresses this machine")
        return
    print("\n  files changed: %d" % changed)
    if args.dry_run:
        print("\nDRY RUN. Nothing written.")
    else:
        print("  backup: %s" % backup)
        print("  Restart the services:  pm2 restart all")


if __name__ == "__main__":
    main()
