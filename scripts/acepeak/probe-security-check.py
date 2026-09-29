#!/usr/bin/env python3
"""Ask security-api the same question login asks, and print what it says.

Run as root ON THE ACEPEAK SERVER.

Login fails with "Request failed with status code 422", which is the HTTP
client's own words, not an explanation. The real rejection comes from
security-api. This sends it the same shape default-api sends and prints the
reply, so the failing field names itself.

The internal secret is read from the service config and used as a header.
It is never printed.
"""
import json, re, sys, urllib.request, urllib.error

ENV = "/var/www/prod/default-api/.env"


def env_get(*names):
    try:
        text = open(ENV, encoding="utf-8", errors="surrogateescape").read()
    except OSError as e:
        sys.exit("Cannot read %s: %s" % (ENV, e))
    out = {}
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, _, v = s.partition("=")
        k = k.strip()
        if k in names:
            v = v.strip()
            if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
                v = v[1:-1]
            out[k] = v
    return out


def post(url, secret, body, label):
    data = json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("x-secure-code", secret)
    print("\n--- %s ---" % label)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            print("  %s  %s" % (r.status, r.read(600).decode(errors="replace")))
    except urllib.error.HTTPError as e:
        print("  %s  %s" % (e.code, e.read(900).decode(errors="replace")))
    except Exception as e:
        print("  request failed: %s" % e)


def main():
    cfg = env_get("SECURITY_ALERT_API_URL", "PRIVATE_CALL_SECRET")
    base = cfg.get("SECURITY_ALERT_API_URL", "").rstrip("/")
    secret = cfg.get("PRIVATE_CALL_SECRET", "")
    if not base:
        sys.exit("SECURITY_ALERT_API_URL is not set in %s" % ENV)
    if not secret:
        sys.exit("PRIVATE_CALL_SECRET is not set in %s" % ENV)
    print("  security service: %s" % base)
    print("  secret: present (%d characters, not shown)" % len(secret))

    # The configured URL already ends in /api/v1, so append only the path.
    url = base + "/internal/actions/check"
    ip = "203.0.113.10"          # documentation range, not a real address
    email = "probe@example.com"

    # Exactly what buildAuthAlertContext produces.
    full = {"rule_key": "user_login_failure_velocity",
            "context": {"scopeType": "ip", "scopeValue": ip, "scopeCountry": None,
                        "userUuid": None, "companyUuid": None,
                        "payload": {"ip_address": ip, "email": email}}}
    post(url, secret, full, "as login sends it")

    # Narrow it down, one difference at a time.
    minimal = {"rule_key": "user_login_failure_velocity",
               "context": {"scopeType": "ip", "scopeValue": ip}}
    post(url, secret, minimal, "minimal context only")

    no_country = json.loads(json.dumps(full))
    no_country["context"].pop("scopeCountry")
    post(url, secret, no_country, "without scopeCountry")

    empty_scope = json.loads(json.dumps(full))
    empty_scope["context"]["scopeValue"] = ""
    post(url, secret, empty_scope, "with an empty scopeValue (expected to fail)")


if __name__ == "__main__":
    main()
