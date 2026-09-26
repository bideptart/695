#!/usr/bin/env python3
"""Add Acepeak's origins to default-api's CORS allow-list.

Run as root ON THE ACEPEAK SERVER.

The list is hard-coded in dist/app.js - there is no setting for it - so this is
a patch to compiled code, which is how this platform has always been changed.
Without it a browser refuses every call the portal makes and the app shows its
maintenance screen, while curl works fine because curl ignores CORS.

Backs the file up, checks it still parses, and leaves the service alone -
restart it yourself once you are happy.

  --dry-run   show what would change
  --apply     change it
"""
import argparse, os, re, shutil, subprocess, sys, time

TARGET = "/var/www/prod/default-api/dist/app.js"
BACKUP_DIR = "/root/acepeak-setup"
ADD = ["https://ucaas.acepeak.com", "https://admin-ucaas2.acepeak.com"]


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    ap.add_argument("--file", default=TARGET)
    args = ap.parse_args()

    if not os.path.isfile(args.file):
        sys.exit("Not found: %s" % args.file)

    src = open(args.file, encoding="utf-8").read()
    m = re.search(r"const allowedOrigins = \[(.*?)\];", src, re.S)
    if not m:
        sys.exit("Could not find the allowedOrigins list in %s" % args.file)

    body = m.group(1)
    present = re.findall(r'"([^"]+)"', body)
    missing = [o for o in ADD if o not in present]

    print("current allow-list (%d):" % len(present))
    for o in present:
        print("    %s" % o)
    print("\nto add (%d):" % len(missing))
    for o in missing:
        print("    %s" % o)

    # Not removed automatically: the other provider's origins. Removing them
    # stops its pages calling this API, which is right for two separate
    # providers - but it is the owner's call, not a side effect of this patch.
    others = [o for o in present if "mycountrymobile.com" in o]
    if others:
        print("\nleft in place, for the owner to decide (%d):" % len(others))
        for o in others:
            print("    %s" % o)
        print("  These let the other provider's pages call this API from a browser.")

    if not missing:
        print("\nNothing to do.")
        return

    if args.dry_run:
        print("\nDRY RUN. Nothing written.")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    os.makedirs(BACKUP_DIR, exist_ok=True)
    backup = os.path.join(BACKUP_DIR, "app.js.bak-cors-" + stamp)
    shutil.copy2(args.file, backup)

    insert = "".join('\n    "%s",' % o for o in missing)
    out = src[:m.start(1)] + insert + body + src[m.end(1):]
    open(args.file, "w", encoding="utf-8").write(out)

    # A file that parses is not proof it runs, but a file that does not parse
    # would take the API down on the next restart.
    r = subprocess.run(["node", "--check", args.file], capture_output=True, text=True)
    if r.returncode != 0:
        shutil.copy2(backup, args.file)
        sys.exit("Patched file does not parse - reverted.\n" + r.stderr[:400])

    print("\n  written, parses cleanly")
    print("  backup: %s" % backup)
    print("\nNot restarted. When ready:  pm2 restart default-api")
    print("Undo:  cp %s %s && pm2 restart default-api" % (backup, args.file))


if __name__ == "__main__":
    main()
