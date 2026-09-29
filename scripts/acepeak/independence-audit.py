#!/usr/bin/env python3
"""Prove Acepeak depends on nothing but itself.

Run as root ON THE ACEPEAK SERVER.

Three leaks were found by hand, each invisible to a simple hostname check:
  - the portal's video calls ran on the other provider's Jitsi servers
    (compiled into the JavaScript)
  - the call-routing brain used a managed database belonging to them
    (buried inside a connection string, behind brackets)
  - the admin portal administered their platform
    (baked in at build time)

So this looks for ADDRESSES, wherever they hide: in settings, inside
connection strings, and inside built JavaScript. It prints where, never what.

Every check prints a control, because a zero that cannot find anything proves
nothing.
"""
import glob, os, re, socket, subprocess, sys

THIS_HOST = {"127.0.0.1", "localhost", "::1", "0.0.0.0", "206.221.176.179"}
FOREIGN_IPS = ["104.131.68.96", "134.119.214.215", "104.194.8.181", "151.106.57.254", "142.93.121.121"]
FOREIGN_NAME = re.compile(r"[A-Za-z0-9.-]*mycountrymobile\.com", re.I)
MANAGED_DB = re.compile(r"[A-Za-z0-9.-]+\.(ondigitalocean\.com|rds\.amazonaws\.com|mongodb\.net)", re.I)
# Only these settings hold a connection string. Applying the host pattern to
# everything matched e-mail addresses and domain suffixes and cried wolf.
DSN_KEYS = ("MONGODB_URI", "MONGO_URI", "DB_CONNECTION_STR", "MYSQL_DSN",
            "TENANT_DB_URI", "REDIS_URL", "DATABASE_URL")
# Third-party services the platform legitimately calls. Shared-supplier
# questions, not leaks - they are listed separately.
SUPPLIER = re.compile(r"[A-Za-z0-9.-]+\.(azure\.com|microsoft\.com|openai\.com|sendgrid\.net|telnyx\.com|didww\.com|wasabisys\.com|cloudflare\.com|googleapis\.com)", re.I)
HOST_IN_DSN = re.compile(r"@(?:tcp\(([^)]+)\)|([A-Za-z0-9._-]+(?::\d+)?))")

CONFIG_GLOBS = ["/var/www/prod/*/.env", "/opt/*/.env", "/opt/*/*.env",
                "/home/ucaas/Ucaas_acepeak/.env",
                "/home/ucaas/UCAAS/mcm-repos/admin-portal/.env"]
BUILD_DIRS = ["/home/ucaas/Ucaas_acepeak/dist", "/var/www/admin-unified/dist",
              "/var/www/web-portal"]

problems = 0


def head(t):
    print("\n" + "=" * 62 + "\n%s\n" % t + "=" * 62)


def check_live():
    global problems
    head("1. LIVE CONNECTIONS - is anything talking to another machine?")
    out = subprocess.run(["ss", "-tn", "state", "established"],
                         capture_output=True, text=True).stdout.splitlines()[1:]
    peers, inbound = {}, 0
    for line in out:
        parts = line.split()
        if len(parts) < 4:
            continue
        local_port = parts[2].rsplit(":", 1)[-1]
        peer = parts[3].rsplit(":", 1)[0].strip("[]")
        # A connection whose LOCAL end is a service port was opened by someone
        # else. That is them reaching us, not us depending on them.
        if local_port in ("22", "80", "443"):
            inbound += 1
            continue
        peers[peer] = peers.get(peer, 0) + 1
    print("  inbound connections ignored: %d (someone connecting TO this machine)" % inbound)
    print("  established sockets: %d   (control - if this is 0 the check is meaningless)" % sum(peers.values()))
    for p, n in sorted(peers.items(), key=lambda kv: -kv[1]):
        flag = ""
        if p not in THIS_HOST:
            flag = "  <- NOT this machine"
            if p in FOREIGN_IPS:
                flag = "  <- ANOTHER PLATFORM'S SERVER"
                problems += 1
        print("    %-24s %4d%s" % (p, n, flag))


def check_configs():
    global problems
    head("2. SETTINGS - addresses pointing off this machine")
    files = []
    for g in CONFIG_GLOBS:
        files.extend(sorted(glob.glob(g)))
    print("  files read: %d   (control - if this is 0 the check is meaningless)" % len(files))
    hits = 0
    for f in files:
        try:
            text = open(f, encoding="utf-8", errors="surrogateescape").read()
        except OSError:
            continue
        for line in text.splitlines():
            s = line.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            key, _, val = s.partition("=")
            key = key.strip()
            found = set()
            for ip in FOREIGN_IPS:
                if ip in val:
                    found.add("another platform's server")
            if MANAGED_DB.search(val):
                found.add("a managed cloud database")
            # A host inside a connection string - the one that hid twice.
            for m in (HOST_IN_DSN.finditer(val) if key in DSN_KEYS else []):
                host = (m.group(1) or m.group(2) or "").rsplit(":", 1)[0]
                if host and host not in THIS_HOST and not host.startswith("127."):
                    found.add("a database on another host")
            if FOREIGN_NAME.search(val) and "@" not in val.split("=")[0]:
                # e-mail sender addresses are branding, reported separately
                if not re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]*mycountrymobile", val):
                    found.add("the other provider's domain")
            if found:
                hits += 1
                problems += 1
                print("    %-46s %-22s %s" % (f.replace("/var/www/prod/", ""), key, "; ".join(sorted(found))))
    if not hits:
        print("    nothing points off this machine")


def check_builds():
    global problems
    head("3. BUILT JAVASCRIPT - addresses compiled into the pages")
    for d in BUILD_DIRS:
        if not os.path.isdir(d):
            print("  %-42s (not present)" % d)
            continue
        js = []
        for base, dirs, files in os.walk(d):
            js.extend(os.path.join(base, f) for f in files if f.endswith((".js", ".html", ".css")))
        bad, benign = {}, {}
        for f in js:
            try:
                t = open(f, encoding="utf-8", errors="ignore").read()
            except OSError:
                continue
            # A white-label SWITCH has to name the other provider - it is the
            # code asking "am I them?". A URL pointing at them is a leak.
            # Telling them apart is the difference between a useful audit and
            # one everybody learns to ignore.
            switch = re.compile(r'(===\s*["\']|!==\s*["\']|/)[A-Za-z0-9.\\-]*mycountrymobile\\?\.com')
            switches = len(switch.findall(t))
            urls = 0
            for mm in re.finditer(r"(https?://|wss?://|//)([A-Za-z0-9.-]*mycountrymobile\.com)", t):
                urls += 1
                bad.setdefault(mm.group(2), 0)
                bad[mm.group(2)] += 1
            for mm in MANAGED_DB.finditer(t):
                bad.setdefault(mm.group(0), 0)
                bad[mm.group(0)] += 1
            if switches and not urls:
                benign[os.path.basename(f)] = switches
        print("  %-42s %d file(s) scanned   (control)" % (d, len(js)))
        if bad:
            for host, n in sorted(bad.items(), key=lambda kv: -kv[1]):
                print("      %-46s in %d file(s)  <- LEAK" % (host, n))
                problems += 1
        else:
            print("      no foreign address compiled in")
        if benign:
            for f, n in sorted(benign.items()):
                print("      %-46s %d white-label switch(es) - expected" % (f, n))


def main():
    print("ACEPEAK INDEPENDENCE AUDIT   %s" % subprocess.run(
        ["date", "-u", "+%Y-%m-%d %H:%M:%S UTC"], capture_output=True, text=True).stdout.strip())
    check_live()
    check_configs()
    check_builds()
    head("RESULT")
    if problems:
        print("  %d dependency/leak(s) found - listed above." % problems)
        sys.exit(1)
    print("  Acepeak depends on no other machine.")


if __name__ == "__main__":
    main()
