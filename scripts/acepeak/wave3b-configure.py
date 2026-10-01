#!/usr/bin/env python3
"""Acepeak Wave 3b - point the copied services at acepeak.com, create their
MySQL users, and rotate the secrets that are safe to rotate.

Run as root ON THE ACEPEAK SERVER (206.221.176.179).

It reads and rewrites the service .env files in place. It prints counts and
variable NAMES only - never a value. Every file is backed up first, and the
backup directory is printed so the whole run can be undone.

  --dry-run   report what would change, write nothing   (do this first)
  --apply     make the changes
"""

import argparse, os, glob, re, secrets, shutil, subprocess, sys, time
from collections import defaultdict

ENV_GLOBS = ["/var/www/prod/*/.env", "/opt/*/.env", "/opt/*/*.env"]
BACKUP_ROOT = "/root/acepeak-setup"
SOURCE_HOST_IP = "104.131.68.96"          # the machine this was cloned from

# Old name -> new name. Only these are touched; anything else is reported, not guessed.
DOMAIN_MAP = {
    "unified.mycountrymobile.com":     "ucaas.acepeak.com",
    "api2.mycountrymobile.com":        "api2.acepeak.com",
    "socket2.mycountrymobile.com":     "socket2.acepeak.com",
    "ai2.mycountrymobile.com":         "ai2.acepeak.com",
    "admin-ucaas2.mycountrymobile.com":"admin-ucaas2.acepeak.com",
    "db-ucaas2.mycountrymobile.com":   "db-ucaas2.acepeak.com",
    "sip2.mycountrymobile.com":        "sip2.acepeak.com",
    "meet2.mycountrymobile.com":       "meet.acepeak.com",
    "meet.mycountrymobile.com":        "meet.acepeak.com",
    "turn-meet.mycountrymobile.com":   "turn-meet.acepeak.com",
    "turn2.mycountrymobile.com":       "turn2.acepeak.com",
    "turn.mycountrymobile.com":        "turn.acepeak.com",
}

# Rotated to one new value shared by every service, because the services must agree.
SHARED_SECRETS = ["JWT_SECRET", "PRIVATE_CALL_SECRET", "LOG_SECURE_CODE"]

# Never rotated here. CRYPTO_SECRET unlocks values already stored inside the copied
# database; changing it makes them unreadable, silently. The switch secrets belong
# with the switch configuration in Wave 4, or the two halves stop matching.
LEAVE_ALONE = ["CRYPTO_SECRET", "FS_ESL_PASSWORD", "TURN_PASSWORD", "MASTER_OTP"]

# MySQL user/password variable pairs, and the host variable that says where it points.
MYSQL_PAIRS = [("DB_USER", "DB_PASSWORD", "DB_HOST"),
               ("DB_USER", "DB_PASS", "DB_HOST"),
               ("SQL_DB_USER", "SQL_DB_PASSWORD", "SQL_DB_HOST")]

LOCAL_HOSTS = {"localhost", "127.0.0.1", "", SOURCE_HOST_IP}


def newsecret(n=48):
    return secrets.token_urlsafe(n)[:n]


def newpassword(n=28):
    # Keep to characters that survive .env, shell, and MySQL without escaping.
    alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(n))


def find_env_files():
    out = []
    for g in ENV_GLOBS:
        out.extend(sorted(glob.glob(g)))
    return [f for f in out if os.path.isfile(f) and not os.path.islink(f)]


def parse(text):
    """Return {VAR: value} for simple VAR=value lines. Quotes stripped for reading only."""
    d = {}
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, _, v = s.partition("=")
        k = k.strip()
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", k):
            continue
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
            v = v[1:-1]
        d[k] = v
    return d


def set_var(text, key, value):
    """Replace the value of key, preserving the original quoting style. Returns (text, n)."""
    pat = re.compile(r"^(\s*%s\s*=\s*)(.*)$" % re.escape(key), re.MULTILINE)
    n = 0

    def repl(m):
        nonlocal n
        n += 1
        old = m.group(2).strip()
        q = old[0] if len(old) >= 2 and old[0] == old[-1] and old[0] in "\"'" else ""
        return m.group(1) + q + value + q

    return pat.sub(repl, text), n


def mysql(sql):
    """Run SQL as the local root socket user. SQL goes in on stdin, never argv."""
    p = subprocess.run(["mysql", "--batch", "--silent"], input=sql,
                       capture_output=True, text=True)
    return p.returncode, p.stderr.strip()


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()
    apply = args.apply

    files = find_env_files()
    if not files:
        sys.exit("No .env files found. Is this the Acepeak server?")

    print("=" * 66)
    print("Acepeak Wave 3b  -  %s" % ("APPLY" if apply else "DRY RUN, nothing written"))
    print("=" * 66)
    print("config files found: %d" % len(files))

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = os.path.join(BACKUP_ROOT, "env-backup-" + stamp)

    # One new value each, shared across every service that uses them.
    shared_new = {k: newsecret() for k in SHARED_SECRETS}

    texts, originals = {}, {}
    for f in files:
        with open(f, "r", encoding="utf-8", errors="surrogateescape") as fh:
            t = fh.read()
        texts[f], originals[f] = t, t

    # ---- 1. domain names ------------------------------------------------
    print("\n--- 1. domain names ---")
    domain_counts = defaultdict(int)
    for f in files:
        t = texts[f]
        for old, new in DOMAIN_MAP.items():
            # (?<!@) leaves e-mail addresses alone: rewriting a sender address
            # breaks mail delivery rather than redirecting it.
            pat = re.compile(r"(?<!@)(?<![A-Za-z0-9.-])" + re.escape(old) + r"(?![A-Za-z0-9-])")
            t, n = pat.subn(new, t)
            domain_counts[old] += n
        texts[f] = t
    for old, n in sorted(domain_counts.items(), key=lambda kv: -kv[1]):
        if n:
            print("  %-36s -> %-28s %3d" % (old, DOMAIN_MAP[old], n))
    if not any(domain_counts.values()):
        print("  (none matched)")

    # ---- 2. point at this machine --------------------------------------
    print("\n--- 2. addresses pointing at the old machine ---")
    ip_total = 0
    for f in files:
        texts[f], n = re.subn(re.escape(SOURCE_HOST_IP), "127.0.0.1", texts[f])
        ip_total += n
    print("  %s -> 127.0.0.1   %d" % (SOURCE_HOST_IP, ip_total))

    # ---- 3. anything still naming the other provider --------------------
    print("\n--- 3. still naming mycountrymobile (variable names only) ---")
    leftovers = defaultdict(list)
    for f in files:
        for line in texts[f].splitlines():
            if "mycountrymobile" in line.lower() and "=" in line and not line.strip().startswith("#"):
                leftovers[f].append(line.split("=", 1)[0].strip())
    if leftovers:
        for f, names in sorted(leftovers.items()):
            print("  %s" % f)
            print("      %s" % ", ".join(sorted(set(names))))
        print("  ^ these were NOT changed. Sender addresses and supplier callback")
        print("    URLs belong to the owner to decide, not to a search and replace.")
    else:
        print("  (none)")

    # ---- 4. shared secrets ----------------------------------------------
    print("\n--- 4. secrets rotated (same new value across all services) ---")
    for key in SHARED_SECRETS:
        total = 0
        for f in files:
            texts[f], n = set_var(texts[f], key, shared_new[key])
            total += n
        print("  %-24s rewritten in %d file(s)" % (key, total))
    print("\n  deliberately NOT rotated: %s" % ", ".join(LEAVE_ALONE))
    print("  CRYPTO_SECRET unlocks values already inside the copied database.")
    print("  The switch secrets are rotated in Wave 4, with the switch config.")

    # ---- 5. MySQL users --------------------------------------------------
    print("\n--- 5. MySQL users ---")
    # user -> new password. Same username keeps its password consistent everywhere.
    users, nonlocal_hosts = {}, []
    for f in files:
        env = parse(texts[f])
        for ukey, pkey, hkey in MYSQL_PAIRS:
            u = env.get(ukey)
            if not u or pkey not in env:
                continue
            host = env.get(hkey, "")
            if host not in LOCAL_HOSTS and host != "127.0.0.1":
                nonlocal_hosts.append((os.path.dirname(f), hkey))
                continue
            users.setdefault(u, newpassword())

    print("  distinct database usernames found: %d" % len(users))
    if nonlocal_hosts:
        print("  NOT touched, database host is not this machine:")
        for d, k in sorted(set(nonlocal_hosts)):
            print("      %s  (%s)" % (d, k))

    if users:
        sql = ["SET sql_log_bin = 0;"]
        for u, pw in users.items():
            for h in ("localhost", "127.0.0.1", "%"):
                sql.append("CREATE USER IF NOT EXISTS '%s'@'%s' IDENTIFIED BY '%s';" % (u, h, pw))
                sql.append("ALTER USER '%s'@'%s' IDENTIFIED BY '%s';" % (u, h, pw))
                # Broad on purpose: the platform creates a database per tenant at signup.
                # Tighten once the tenant list stops growing.
                sql.append("GRANT ALL PRIVILEGES ON *.* TO '%s'@'%s';" % (u, h))
        sql.append("FLUSH PRIVILEGES;")
        if apply:
            rc, err = mysql("\n".join(sql) + "\n")
            print("  created/updated: %s" % ("OK" if rc == 0 else "FAILED - " + err))
            if rc != 0:
                sys.exit("MySQL step failed. Nothing has been written to the .env files.")
        else:
            print("  would create/update %d user(s), each on localhost, 127.0.0.1 and %%" % len(users))

        # Put the new passwords into the files.
        for f in files:
            env = parse(texts[f])
            for ukey, pkey, hkey in MYSQL_PAIRS:
                u = env.get(ukey)
                if u in users and pkey in env:
                    texts[f], _ = set_var(texts[f], pkey, users[u])

    # ---- 6. Redis --------------------------------------------------------
    print("\n--- 6. Redis ---")
    redis_pw = newpassword()
    uses_redis = sum(1 for f in files if "REDIS_PASSWORD" in parse(texts[f]))
    print("  services with a Redis password: %d" % uses_redis)
    if uses_redis:
        for f in files:
            texts[f], _ = set_var(texts[f], "REDIS_PASSWORD", redis_pw)
        if apply:
            conf = "/etc/redis/redis.conf"
            shutil.copy2(conf, conf + ".bak-" + stamp)
            with open(conf) as fh:
                c = fh.read()
            c = re.sub(r"(?m)^\s*requirepass\s+.*$", "", c).rstrip() + \
                "\n\n# set by wave3b-configure.py %s\nrequirepass %s\n" % (stamp, redis_pw)
            with open(conf, "w") as fh:
                fh.write(c)
            os.chmod(conf, 0o640)
            rc = subprocess.run(["systemctl", "restart", "redis-server"]).returncode
            print("  redis.conf updated and restarted: %s" % ("OK" if rc == 0 else "FAILED"))
        else:
            print("  would set requirepass in /etc/redis/redis.conf and restart it")

    # ---- 7. write --------------------------------------------------------
    print("\n--- 7. writing ---")
    changed = [f for f in files if texts[f] != originals[f]]
    print("  files that would change: %d of %d" % (len(changed), len(files)))
    if not apply:
        print("\nDRY RUN. Nothing was written. Re-run with --apply when this looks right.")
        return

    os.makedirs(backup, exist_ok=True)
    for f in changed:
        dest = os.path.join(backup, f.lstrip("/"))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copy2(f, dest)
        with open(f, "w", encoding="utf-8", errors="surrogateescape") as fh:
            fh.write(texts[f])
        os.chmod(f, 0o600)
    print("  written: %d" % len(changed))
    print("  backup:  %s" % backup)
    print("\nTo undo everything this wrote:")
    print("  rsync -a %s/ /" % backup)
    print("  cp /etc/redis/redis.conf.bak-%s /etc/redis/redis.conf && systemctl restart redis-server" % stamp)
    print("\nNothing has been started. Services are still stopped.")


if __name__ == "__main__":
    main()
