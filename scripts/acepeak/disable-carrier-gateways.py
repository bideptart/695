#!/usr/bin/env python3
"""Stop Acepeak's switch registering to the carrier.

Run as root ON THE ACEPEAK SERVER, BEFORE FreeSWITCH is started for the
first time.

The switch configuration was copied from the other provider, gateway
credentials included. FreeSWITCH registers its gateways the moment it starts.
If Acepeak registers with the other provider's SIP account, the carrier may
begin sending THEIR live inbound calls here - a real-world outage on a
platform this work is not supposed to touch.

This moves every gateway definition out of the way. Internal extensions still
register and internal calls still work; only the carrier link is off.

It reports counts and file names, never the contents.

  --dry-run / --apply / --restore <folder>
"""
import argparse, os, shutil, sys, time

PROFILES = "/etc/freeswitch/sip_profiles"
PARK = "/etc/freeswitch/gateways-disabled"


def gateway_files():
    out = []
    if not os.path.isdir(PROFILES):
        return out
    for base, dirs, files in os.walk(PROFILES):
        for f in files:
            if not f.endswith(".xml"):
                continue
            p = os.path.join(base, f)
            try:
                text = open(p, encoding="utf-8", errors="ignore").read()
            except OSError:
                continue
            # A gateway definition is what registers to a carrier.
            if "<gateway" in text:
                out.append(p)
    return sorted(out)


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    g.add_argument("--restore", metavar="FOLDER")
    args = ap.parse_args()

    if args.restore:
        src = args.restore
        if not os.path.isdir(src):
            sys.exit("Not a folder: %s" % src)
        n = 0
        for base, dirs, files in os.walk(src):
            for f in files:
                s = os.path.join(base, f)
                d = os.path.join(PROFILES, os.path.relpath(s, src))
                os.makedirs(os.path.dirname(d), exist_ok=True)
                shutil.move(s, d)
                n += 1
        print("  restored %d gateway file(s). Reload the switch to apply." % n)
        return

    found = gateway_files()
    print("  gateway definitions found: %d" % len(found))
    for p in found:
        print("      %s" % os.path.relpath(p, PROFILES))
    if not found:
        print("\n  Nothing registers to a carrier. Safe to start.")
        return

    if args.dry_run:
        print("\nDRY RUN. Nothing moved.")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    park = PARK + "-" + stamp
    for p in found:
        d = os.path.join(park, os.path.relpath(p, PROFILES))
        os.makedirs(os.path.dirname(d), exist_ok=True)
        shutil.move(p, d)
    print("\n  moved to: %s" % park)
    print("  The switch can now start without reaching the carrier.")
    print("  To put them back:  %s --restore %s" % (sys.argv[0], park))


if __name__ == "__main__":
    main()
