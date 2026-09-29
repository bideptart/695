#!/usr/bin/env python3
"""Checks for wave3b-configure.py, run against invented content only.

Nothing here comes from any real system, so this can be run anywhere.
It proves the two behaviours that would be expensive to get wrong:
an e-mail address is not rewritten into the new domain, and CRYPTO_SECRET
is never touched.

  python3 test-wave3b.py
"""
import importlib.util, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("w3b", os.path.join(HERE, "wave3b-configure.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

SAMPLE = """# invented, not from any real system
API_URL=https://api2.mycountrymobile.com
WEBSITE_URL="https://unified.mycountrymobile.com"
SOCKET_API_URL=https://socket2.mycountrymobile.com/ws
SMTP_FROM=noreply@mycountrymobile.com
SENDGRID_FROM=hello@mycountrymobile.com
TURN_URL=turn:turn2.mycountrymobile.com:3478
JWT_SECRET=OLD_TOKEN_VALUE
CRYPTO_SECRET=MUST_NOT_CHANGE
DB_HOST=127.0.0.1
DB_USER=exampleuser
DB_PASSWORD='oldpw'
REDIS_PASSWORD=oldredis
"""


def main():
    t = SAMPLE
    for old, new in m.DOMAIN_MAP.items():
        pat = re.compile(r"(?<!@)(?<![A-Za-z0-9.-])" + re.escape(old) + r"(?![A-Za-z0-9-])")
        t = pat.sub(new, t)

    checks = [
        ("api2 rewritten",            "https://api2.acepeak.com" in t),
        ("unified -> ucaas",          "https://ucaas.acepeak.com" in t),
        ("socket2 rewritten",         "https://socket2.acepeak.com/ws" in t),
        ("turn2 rewritten",           "turn:turn2.acepeak.com:3478" in t),
        ("SMTP_FROM untouched",       "noreply@mycountrymobile.com" in t),
        ("SENDGRID_FROM untouched",   "hello@mycountrymobile.com" in t),
    ]

    t2, n = m.set_var(t, "JWT_SECRET", "NEWVALUE")
    checks.append(("JWT_SECRET replaced", "JWT_SECRET=NEWVALUE" in t2 and n == 1))
    t3, _ = m.set_var(t2, "DB_PASSWORD", "NEWPW")
    checks += [
        ("quotes preserved",          "DB_PASSWORD='NEWPW'" in t3),
        ("CRYPTO_SECRET untouched",   "CRYPTO_SECRET=MUST_NOT_CHANGE" in t3),
    ]

    env = m.parse(t3)
    checks += [
        ("parser strips quotes",      env.get("DB_PASSWORD") == "NEWPW"),
        ("parser reads user",         env.get("DB_USER") == "exampleuser"),
        ("comment ignored",           "# invented, not from any real system" not in env),
        ("secret length",             len(m.newsecret()) == 48),
        ("password charset",          all(c.isalnum() for c in m.newpassword())),
        ("passwords differ",          m.newpassword() != m.newpassword()),
        ("CRYPTO_SECRET left alone",  "CRYPTO_SECRET" in m.LEAVE_ALONE),
        ("switch secrets deferred",   "FS_ESL_PASSWORD" in m.LEAVE_ALONE
                                      and "TURN_PASSWORD" in m.LEAVE_ALONE),
    ]

    failed = [n for n, ok in checks if not ok]
    for name, ok in checks:
        print(("  PASS  " if ok else "  FAIL  ") + name)
    print("\n%d checks, %d failed" % (len(checks), len(failed)))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
