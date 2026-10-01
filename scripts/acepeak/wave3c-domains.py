#!/usr/bin/env python3
"""Acepeak Wave 3c - the domain names Wave 3b's map did not cover.

Wave 3b only knew full host names, so the bare domain and several subdomains
were left behind. This finishes the job, using the exact list that
report-remaining-domains.py found on this machine.

Prints counts and setting names only - never a value. Backs up every file it
touches and prints the command that undoes the run.

  --dry-run   report, write nothing   (run this first)
  --apply     make the changes
"""
import argparse, glob, os, re, shutil, sys, time
from collections import defaultdict

ENV_GLOBS = ["/var/www/prod/*/.env", "/opt/*/.env", "/opt/*/*.env"]
BACKUP_ROOT = "/root/acepeak-setup"

# Full host names, longest first so a subdomain is never eaten by a shorter rule.
HOST_MAP = [
    ("admin-ucaas.mycountrymobile.com", "admin-ucaas2.acepeak.com"),
    ("api-qa.mycountrymobile.com",      "api2.acepeak.com"),
    ("ucaas.mycountrymobile.com",       "ucaas.acepeak.com"),
    ("api.mycountrymobile.com",         "api2.acepeak.com"),
    ("ai.mycountrymobile.com",          "ai2.acepeak.com"),
]

# The bare domain, used by BASE_DOMAIN and DOMAIN_SUFFIX to build SIP addresses.
BARE_OLD, BARE_NEW = "mycountrymobile.com", "acepeak.com"

# These hold a suffix, so the value legitimately begins with a dot
# (".mycountrymobile.com"). The ordinary rule refuses to match after a dot,
# to stop it eating the tail of a subdomain, so they need their own pass.
SUFFIX_VARS = {"DOMAIN_SUFFIX"}

# Left alone on purpose, and reported instead. Each needs an owner decision,
# because there is no Acepeak equivalent to point them at.
HOLD = {
    "INBOX_API_URL":        "no inbox service exists on this machine",
    "SMS_SERVICE_API_URL":  "an outside SMS supplier, not one of our hosts",
}


def files_to_scan():
    out = []
    for g in ENV_GLOBS:
        out.extend(sorted(glob.glob(g)))
    return [f for f in out if os.path.isfile(f) and not os.path.islink(f)]


def rewrite_line(line):
    """Return (new_line, [(old_host, new_host)]) for one VAR=value line."""
    if not line.strip() or line.strip().startswith("#") or "=" not in line:
        return line, []
    key, sep, value = line.partition("=")
    k = key.strip()

    if k in HOLD:
        return line, []
    # An e-mail address is a sender identity. Rewriting it stops mail leaving.
    # A suffix variable is exempt: "@domain" there is a SIP tail, not a sender.
    if k not in SUFFIX_VARS and re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]*mycountrymobile", value):
        return line, []

    hits = []
    for old, new in HOST_MAP:
        pat = re.compile(r"(?<!@)(?<![A-Za-z0-9.-])" + re.escape(old) + r"(?![A-Za-z0-9-])")
        value, n = pat.subn(new, value)
        if n:
            hits.append((old, new, n))
    # Bare domain last. The lookbehind stops it matching inside a subdomain,
    # and requiring ".com" stops it touching mycountrymobile_db. A suffix
    # variable is allowed to match after its leading dot.
    if k in SUFFIX_VARS:
        # A suffix variable holds nothing but a domain tail. It is commonly
        # written "@domain" for SIP, so the e-mail guard must not apply here -
        # that guard is what stopped this one changing on the first two passes.
        pat = re.compile(re.escape(BARE_OLD))
    else:
        pat = re.compile(r"(?<!@)(?<![A-Za-z0-9.-])" + re.escape(BARE_OLD) + r"(?![A-Za-z0-9-])")
    value, n = pat.subn(BARE_NEW, value)
    if n:
        hits.append((BARE_OLD, BARE_NEW, n))

    return (key + sep + value, hits) if hits else (line, [])


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    files = files_to_scan()
    if not files:
        sys.exit("No config files found. Is this the Acepeak server?")

    print("=" * 66)
    print("Acepeak Wave 3c  -  %s" % ("APPLY" if args.apply else "DRY RUN, nothing written"))
    print("=" * 66)

    counts = defaultdict(int)
    touched = defaultdict(set)     # (old,new) -> {(service, VAR)}
    new_text, changed = {}, []

    for f in files:
        service = os.path.basename(os.path.dirname(f))
        original = open(f, encoding="utf-8", errors="surrogateescape").read()
        lines_out = []
        for line in original.splitlines(keepends=True):
            stripped = line.rstrip("\r\n")
            ending = line[len(stripped):]
            out, hits = rewrite_line(stripped)
            for old, new, n in hits:
                counts[(old, new)] += n
                touched[(old, new)].add((service, out.partition("=")[0].strip()))
            lines_out.append(out + ending)
        text = "".join(lines_out)
        new_text[f] = text
        if text != original:
            changed.append(f)

    print("\n--- changes ---")
    if not counts:
        print("  nothing left to change")
    for (old, new), n in sorted(counts.items(), key=lambda kv: -kv[1]):
        print("\n  %s  ->  %s   (%d)" % (old, new, n))
        for service, var in sorted(touched[(old, new)]):
            print("      %-26s %s" % (service, var))

    print("\n--- deliberately left alone ---")
    for var, why in HOLD.items():
        print("  %-22s %s" % (var, why))
    print("  %-22s %s" % ("e-mail addresses", "sender identities; changing one stops mail leaving"))

    print("\n--- files ---")
    print("  would change: %d of %d" % (len(changed), len(files)))
    if not args.apply:
        print("\nDRY RUN. Nothing written.")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = os.path.join(BACKUP_ROOT, "env-backup-3c-" + stamp)
    os.makedirs(backup, exist_ok=True)
    for f in changed:
        dest = os.path.join(backup, f.lstrip("/"))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copy2(f, dest)
        with open(f, "w", encoding="utf-8", errors="surrogateescape") as fh:
            fh.write(new_text[f])
        os.chmod(f, 0o600)
    print("  written: %d" % len(changed))
    print("  backup:  %s" % backup)
    print("\nTo undo this run:\n  rsync -a %s/ /" % backup)
    print("\nNothing has been started.")


if __name__ == "__main__":
    main()
