#!/usr/bin/env python3
"""Give every Redis-using service the Redis password.

Run as root ON THE ACEPEAK SERVER.

Wave 3b set a password on Redis but only wrote it into the services that
already had a REDIS_PASSWORD line. security-api had none, so it connects
without one and Redis answers "NOAUTH Authentication required". That is what
broke logging in: default-api asks security-api to run its login-abuse check,
security-api cannot reach Redis, and the failure is passed back to the browser
as the meaningless "Request failed with status code 422".

Copies the existing password from a service that has it into the ones that do
not. The value is never printed.

  --dry-run / --apply
"""
import argparse, glob, os, re, shutil, sys, time

ENV_GLOBS = ["/var/www/prod/*/.env", "/opt/*/.env"]
BACKUP_ROOT = "/root/acepeak-setup"


def read(path):
    return open(path, encoding="utf-8", errors="surrogateescape").read()


def get_var(text, key):
    m = re.search(r"(?m)^\s*%s\s*=\s*(.*)$" % re.escape(key), text)
    if not m:
        return None
    v = m.group(1).strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        v = v[1:-1]
    return v


def uses_redis(service_dir):
    """Does this service's code mention redis at all?"""
    for base, dirs, files in os.walk(service_dir):
        dirs[:] = [d for d in dirs if d != "node_modules"]
        for f in files:
            if f.endswith(".js"):
                try:
                    if "redis" in open(os.path.join(base, f), encoding="utf-8",
                                       errors="ignore").read(400000).lower():
                        return True
                except OSError:
                    pass
        if base.count(os.sep) - service_dir.count(os.sep) > 3:
            dirs[:] = []
    return False


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    files = []
    for pat in ENV_GLOBS:
        files.extend(sorted(glob.glob(pat)))

    password = None
    source = None
    for f in files:
        v = get_var(read(f), "REDIS_PASSWORD")
        if v:
            password, source = v, f
            break
    if not password:
        sys.exit("No REDIS_PASSWORD found in any service config - nothing to copy.")

    print("  password found in : %s" % source)
    print("  length            : %d characters (not shown)" % len(password))

    need, have, irrelevant = [], [], []
    for f in files:
        service = os.path.dirname(f)
        name = os.path.basename(service)
        if get_var(read(f), "REDIS_PASSWORD"):
            have.append(name)
        elif uses_redis(service):
            need.append(f)
        else:
            irrelevant.append(name)

    print("\n  already have it   : %s" % (", ".join(sorted(have)) or "none"))
    print("  NEED it           : %s" % (", ".join(sorted(os.path.basename(os.path.dirname(f)) for f in need)) or "none"))
    print("  do not use Redis  : %d services" % len(irrelevant))

    if not need:
        print("\nNothing to do.")
        return
    if args.dry_run:
        print("\nDRY RUN. Nothing written.")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = os.path.join(BACKUP_ROOT, "redis-fix-backup-" + stamp)
    for f in need:
        dest = os.path.join(backup, f.lstrip("/"))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copy2(f, dest)
        text = read(f)
        if not text.endswith("\n"):
            text += "\n"
        text += "\n# added %s: Redis requires a password on this machine\nREDIS_PASSWORD=%s\n" % (stamp, password)
        with open(f, "w", encoding="utf-8", errors="surrogateescape") as fh:
            fh.write(text)
        os.chmod(f, 0o600)
        print("  written: %s" % f)

    print("\n  backup: %s" % backup)
    print("  Now restart them:  pm2 restart all")


if __name__ == "__main__":
    main()
