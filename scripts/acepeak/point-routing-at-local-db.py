#!/usr/bin/env python3
"""Point the call-routing services at THIS machine's database.

Run as root ON THE ACEPEAK SERVER.

The copied configuration sends these services to a DigitalOcean managed
database belonging to the other provider. Left as it is, Acepeak's call
routing reads and writes MyCountryMobile's production data.

Also replaces the start wrapper. The previous one used the shell's `.` to load
the settings file, and the connection string contains brackets - tcp(host:port)
- which the shell cannot parse, so the setting never reached the service at
all. This wrapper reads the file line by line instead.

Host names and values are not printed; only what changed.

  --dry-run / --apply
"""
import argparse, os, re, shutil, sys, time

SERVICES = [
    ("fs-xml-api",           "/opt/fs-xml-api-1.2.5",     "dialplan_service.py"),
    ("fs-directory-manager", "/opt/fs-directory-manager", "directory_service.py"),
    ("queue-agent-service",  "/opt/queue-agent-service",  "queue_agent_service.py"),
]
LOCAL = "127.0.0.1:3306"
BACKUP_ROOT = "/root/acepeak-setup"

WRAPPER = """#!/bin/bash
# pm2 starts this with an empty environment. The settings live beside it.
# Read line by line: the connection string contains brackets, which the
# shell's own `.` cannot parse - that silently left the service unconfigured.
cd {d} || exit 1
if [ -f ./.env ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|'#'*) continue;; *=*) ;; *) continue;; esac
    key=${{line%%=*}}
    val=${{line#*=}}
    key=$(printf '%s' "$key" | tr -d '[:space:]')
    export "$key=$val"
  done < ./.env
fi
exec python3 {script}
"""


def envfiles(d):
    out = []
    for n in (".env", os.path.basename(d).split("-1.")[0] + ".env"):
        p = os.path.join(d, n)
        if os.path.isfile(p):
            out.append(p)
    return out


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = os.path.join(BACKUP_ROOT, "routing-localdb-" + stamp)
    remote_found = 0

    print("--- connection strings ---")
    for name, d, script in SERVICES:
        for f in envfiles(d):
            text = open(f, encoding="utf-8", errors="surrogateescape").read()
            m = re.search(r"(?m)^(\s*MYSQL_DSN\s*=\s*)(.*)$", text)
            if not m:
                continue
            dsn = m.group(2).strip()
            # Go style: user:pass@tcp(host:port)/db?params
            hm = re.search(r"@tcp\(([^)]*)\)", dsn)
            if not hm:
                print("  %-44s not a tcp(...) connection string - left alone" % f)
                continue
            host = hm.group(1)
            if host == LOCAL:
                print("  %-44s already local" % f)
                continue
            is_remote = not host.startswith(("127.", "localhost"))
            if is_remote:
                remote_found += 1
            new_dsn = dsn.replace("@tcp(%s)" % host, "@tcp(%s)" % LOCAL)
            # A local server does not use TLS; leaving the flag on breaks it.
            new_dsn = re.sub(r"[?&]tls=[^&]*", "", new_dsn)
            print("  %-44s %s -> %s" % (f, "REMOTE database" if is_remote else "elsewhere", LOCAL))
            if args.apply:
                dest = os.path.join(backup, f.lstrip("/"))
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                shutil.copy2(f, dest)
                out = text[:m.start(2)] + new_dsn + text[m.end(2):]
                with open(f, "w", encoding="utf-8", errors="surrogateescape") as fh:
                    fh.write(out)
                os.chmod(f, 0o600)

    print("\n  connection strings pointing OFF this machine: %d" % remote_found)

    print("\n--- start wrappers ---")
    for name, d, script in SERVICES:
        w = os.path.join(d, "run-with-env.sh")
        print("  %-24s %s" % (name, w))
        if args.apply:
            with open(w, "w") as fh:
                fh.write(WRAPPER.format(d=d, script=script))
            os.chmod(w, 0o750)

    if not args.apply:
        print("\nDRY RUN. Nothing written.")
        return
    print("\n  backup: %s" % backup)
    print("  Now:  pm2 restart fs-xml-api fs-directory-manager queue-agent-service")


if __name__ == "__main__":
    main()
