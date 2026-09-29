#!/usr/bin/env python3
"""List the domain names still pointing at the old provider.

Run as root ON THE ACEPEAK SERVER, after wave3b-configure.py.

It prints ONLY host names and the setting they appear in. It never prints a
password, a key, a connection string or any other value - the output is
matched against a strict host-name pattern and nothing else is ever shown.

Database names such as mycountrymobile_db are deliberately excluded: the
databases really are called that, and renaming them would break the copy.
"""
import glob, os, re
from collections import defaultdict

ENV_GLOBS = ["/var/www/prod/*/.env", "/opt/*/.env", "/opt/*/*.env"]

# A host name and nothing else. Anything that does not match this is not printed.
HOST = re.compile(r"(?<![A-Za-z0-9._-])((?:[A-Za-z0-9-]+\.)*mycountrymobile\.com)(?![A-Za-z0-9-])")


def main():
    files = []
    for g in ENV_GLOBS:
        files.extend(sorted(glob.glob(g)))

    by_host = defaultdict(set)   # host -> {(service, VARIABLE)}
    emails = defaultdict(set)    # settings holding an e-mail address, named only

    for f in files:
        service = os.path.basename(os.path.dirname(f))
        try:
            text = open(f, encoding="utf-8", errors="surrogateescape").read()
        except OSError:
            continue
        for line in text.splitlines():
            s = line.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            key, _, value = s.partition("=")
            key = key.strip()
            if "mycountrymobile" not in value.lower():
                continue
            if re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]*mycountrymobile", value):
                emails[service].add(key)
                continue
            for m in HOST.finditer(value):
                by_host[m.group(1)].add((service, key))

    print("=" * 64)
    print("Domain names still pointing at the old provider")
    print("=" * 64)
    if not by_host:
        print("\n  none")
    for host in sorted(by_host, key=lambda h: (h.count("."), h)):
        print("\n  %s" % host)
        for service, key in sorted(by_host[host]):
            print("      %-24s %s" % (service, key))

    if emails:
        print("\n" + "-" * 64)
        print("Settings holding an e-mail address (addresses NOT shown).")
        print("These are sender identities. Changing one stops mail leaving")
        print("until the new address is verified with the mail provider.")
        for service in sorted(emails):
            print("  %-24s %s" % (service, ", ".join(sorted(emails[service]))))

    print("\n" + "-" * 64)
    print("Database names containing 'mycountrymobile' were ignored on purpose:")
    print("the databases really are called that, and the copy depends on it.")


if __name__ == "__main__":
    main()
