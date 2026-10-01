#!/usr/bin/env python3
"""Get the call-routing services running.

Run as root ON THE ACEPEAK SERVER.

Two faults, both from the migration:

1. The services read their settings from the ENVIRONMENT, and pm2 started them
   with an empty one, so they exit with "MYSQL_DSN environment variable is
   required". Fixed with a small wrapper that loads the .env sitting beside
   each script and then runs it.

2. Wave 3b rotated the database password, but it only rewrote DB_PASSWORD and
   SQL_DB_PASSWORD. MYSQL_DSN carries the password INSIDE a connection string
   and was never touched, so it still holds the old one. Rewritten here to
   match.

Values are never printed.

  --dry-run / --apply
"""
import argparse, glob, os, re, shutil, subprocess, sys, time

SERVICES = [
    ("fs-xml-api",             "/opt/fs-xml-api-1.2.5",        "dialplan_service.py"),
    ("fs-directory-manager",   "/opt/fs-directory-manager",    "directory_service.py"),
    ("queue-agent-service",    "/opt/queue-agent-service",     "queue_agent_service.py"),
    ("callcenter-config-shim", "/opt/callcenter-config-shim",  "callcenter_config_shim.py"),
    ("recording-control",      "/opt/recording-control",       "recording_control.py"),
]
BACKUP_ROOT = "/root/acepeak-setup"


def read(p):
    return open(p, encoding="utf-8", errors="surrogateescape").read()


def get_var(text, key):
    m = re.search(r"(?m)^\s*%s\s*=\s*(.*)$" % re.escape(key), text)
    if not m:
        return None
    v = m.group(1).strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        v = v[1:-1]
    return v


def current_password():
    """The password the database actually has now, taken from a service that
    Wave 3b did rewrite."""
    for f in sorted(glob.glob("/var/www/prod/*/.env")):
        t = read(f)
        u = get_var(t, "DB_USER")
        p = get_var(t, "DB_PASSWORD") or get_var(t, "DB_PASS")
        if u and p:
            return u, p
    return None, None


def rewrite_dsn(dsn, user, password):
    """Replace the password inside a connection string, leaving all else alone.
    Handles both mysql://user:pass@host/db and Go style user:pass@tcp(host)/db."""
    m = re.match(r"^(?P<pre>[a-zA-Z0-9+]*://)?(?P<user>[^:/@]+):(?P<pw>[^@]*)@(?P<rest>.*)$", dsn)
    if not m:
        return None
    return "%s%s:%s@%s" % (m.group("pre") or "", m.group("user"), password, m.group("rest"))


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    user, password = current_password()
    if not password:
        sys.exit("Could not find the current database password in any service config.")
    print("  database user   : %s" % user)
    print("  current password: found (%d characters, not shown)" % len(password))

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = os.path.join(BACKUP_ROOT, "routing-fix-" + stamp)

    print("\n--- 1. connection strings ---")
    changed = []
    for name, d, script in SERVICES:
        for env in (os.path.join(d, ".env"), os.path.join(d, os.path.basename(d).split("-1.")[0] + ".env")):
            if not os.path.isfile(env):
                continue
            text = read(env)
            dsn = get_var(text, "MYSQL_DSN")
            if not dsn:
                continue
            new = rewrite_dsn(dsn, user, password)
            if new is None:
                print("  %-44s could not parse - left alone" % env)
                continue
            if new == dsn:
                print("  %-44s already correct" % env)
                continue
            print("  %-44s password updated" % env)
            if args.apply:
                dest = os.path.join(backup, env.lstrip("/"))
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                shutil.copy2(env, dest)
                out = re.sub(r"(?m)^(\s*MYSQL_DSN\s*=\s*)(.*)$",
                             lambda mm: mm.group(1) + new, text)
                with open(env, "w", encoding="utf-8", errors="surrogateescape") as fh:
                    fh.write(out)
                os.chmod(env, 0o600)
            changed.append(env)

    print("\n--- 2. start wrappers ---")
    for name, d, script in SERVICES:
        if not os.path.isfile(os.path.join(d, script)):
            print("  %-24s script missing - skipped" % name)
            continue
        envfile = ".env" if os.path.isfile(os.path.join(d, ".env")) else None
        wrapper = os.path.join(d, "run-with-env.sh")
        body = "#!/bin/bash\n# pm2 starts this with an empty environment; the settings live beside it.\ncd %s || exit 1\n" % d
        if envfile:
            body += "set -a\n. ./%s\nset +a\n" % envfile
        body += "exec python3 %s\n" % script
        print("  %-24s %s" % (name, wrapper + ("" if envfile else "   (no .env found)")))
        if args.apply:
            with open(wrapper, "w") as fh:
                fh.write(body)
            os.chmod(wrapper, 0o750)

    if not args.apply:
        print("\nDRY RUN. Nothing written.")
        return

    print("\n--- 3. restarting under pm2 ---")
    for name, d, script in SERVICES:
        wrapper = os.path.join(d, "run-with-env.sh")
        if not os.path.isfile(wrapper):
            continue
        subprocess.run(["pm2", "delete", name], capture_output=True)
        subprocess.run(["pm2", "start", wrapper, "--name", name, "--cwd", d,
                        "--interpreter", "bash",
                        "-o", "/var/log/acepeak/%s.out.log" % name,
                        "-e", "/var/log/acepeak/%s.err.log" % name],
                       capture_output=True)
    subprocess.run(["pm2", "save"], capture_output=True)
    print("  restarted. Backup of the config files: %s" % backup)


if __name__ == "__main__":
    main()
