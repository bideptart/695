#!/usr/bin/env python3
"""S2 - platform / customer separation, probed over real HTTP.

Every operation in platform-api's docs/openapi.yaml is called four ways that
must each be refused with 401, and twice more as the controls:

  (a) no Authorization header at all
  (b) a customer-shaped token signed with JWT_SECRET
  (c) a platform token, correctly signed, that expired an hour ago
  (d) a platform token, correctly signed, with aud "mcm-customer"

  CONTROL 1  the same operation with a real platform_owner token -> never 401
  CONTROL 2  an invented route -> 404, not 401 and not 200

Why a 400 counts as a pass for CONTROL 1: the gate runs BEFORE validation
(src/core/registry.ts:149-155), so a 400 means the caller got through the gate
and was stopped by a schema. Write routes are therefore probed with an empty
body on purpose - the control proves the gate allowed without the handler doing
any work. Nothing destructive runs.

HOST: 127.0.0.1 on 134.119.214.215. Never 104.194.8.181.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request

import yaml

BASE = os.environ.get("PA10_BASE", "http://127.0.0.1:18190/api/platform/v1")
SPEC = os.environ.get("PA10_OPENAPI")
if not SPEC:
    sys.exit("REFUSING: $PA10_OPENAPI is not set - see backend-patches/platform-account/deploy-steps/harness.env.example")
SEED = os.environ["PA10_SEED"]
HOST = os.environ.get("PA10_DB", "134.119.214.215 (215)")

seed = json.load(open(SEED))
OWNER = seed["all_owner"]["token"]

BAD_TOKENS = [
    ("no token at all", None),
    ("a customer token signed with JWT_SECRET", seed["token_customer_shape"]),
    ("a platform token signed with the CUSTOMER secret", seed["token_customer_secret"]),
    ("an expired platform token", seed["token_expired"]),
    ('a platform token with aud "mcm-customer"', seed["token_wrong_aud"]),
    ('a forged token with alg "none"', seed["token_alg_none"]),
]

# The routes that are public by design. platform-api's own security test
# (tests/integration/int-security.test.ts) states there are five, each with a
# written justification. They are listed here so that a SIXTH public route
# appearing later shows up as a failure rather than being quietly tolerated.
PUBLIC = {
    ("get", "/health"),
    ("post", "/auth/login"),
    ("post", "/auth/mfa/verify"),
    ("post", "/identity/admins/accept-invite"),
    ("post", "/impersonation/redeem"),
}

FILLER = {
    "uuid": "00000000-0000-4000-8000-000000000000",
    "call_uuid": "pa10-probe-call",
    "company_uuid": "00000000-0000-4000-8000-000000000000",
}


def fill(path: str) -> str:
    def one(m: re.Match) -> str:
        return FILLER.get(m.group(1), FILLER["uuid"])

    return re.sub(r"\{([^}]+)\}", one, path)


def call(method: str, path: str, token):
    req = urllib.request.Request(BASE + path, method=method.upper())
    if token is not None:
        req.add_header("authorization", "Bearer " + token)
    if method.upper() in ("post", "put", "patch", "POST", "PUT", "PATCH"):
        req.add_header("content-type", "application/json")
        req.data = b"{}"
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, r.read(400)
    except urllib.error.HTTPError as e:
        return e.code, e.read(400)
    except Exception as e:  # noqa: BLE001
        return 0, str(e).encode()


spec = yaml.safe_load(open(SPEC))
ops = []
for path, item in spec["paths"].items():
    for method, op in item.items():
        if method in ("get", "post", "put", "patch", "delete"):
            ops.append((method, path))
ops.sort()

print("=" * 62)
print(" S2 - platform / customer separation, every documented operation")
print(f" Evidence host: {HOST}")
print(f" Operations in docs/openapi.yaml: {len(ops)} over {len(spec['paths'])} paths")
print("=" * 62)

passes = failures = 0
fail_lines = []
public_seen = set()

for method, path in ops:
    url = fill(path)
    is_public = (method, path) in PUBLIC
    for label, token in BAD_TOKENS:
        status, body = call(method, url, token)
        if is_public:
            # A public route must NOT be 401 - that is what makes it public.
            # It is still checked, so a route that silently becomes public
            # is caught by the list above rather than by nobody.
            if status == 401:
                failures += 1
                fail_lines.append(
                    f"{method.upper()} {path}: listed as public but answered 401 to {label}")
            else:
                passes += 1
            public_seen.add((method, path))
            continue
        if status == 401:
            passes += 1
        else:
            failures += 1
            fail_lines.append(
                f"{method.upper()} {path}: {label} -> {status} (expected 401) "
                f"body={body[:120]!r}")

print()
print(f"--- THE PROBE: {len(ops) - len(PUBLIC)} guarded operations x {len(BAD_TOKENS)} refusable tokens ---")
print(f"  401 as required: {passes}")
print(f"  not 401:         {failures}")

# ------------------------------------------------------------ CONTROL 1
# POST /auth/logout is left out of the sweep and done last, on its own token.
# The first run included it: it ends the session, and the 88 operations that
# came after it alphabetically all answered 401 SESSION_NOT_LIVE. That was the
# control working exactly as intended - it caught a fault in the harness before
# the harness could report a fault in the service.
print()
print("--- CONTROL 1: a real platform_owner token is never 401 --------")
print("  POST /auth/logout is excluded here and probed last: it ends the")
print("  session, and every later call would then be a 401 of my own making.")
ctl_ok = ctl_bad = 0
ctl_lines = []
for method, path in ops:
    if (method, path) == ("post", "/auth/logout"):
        continue
    status, body = call(method, fill(path), OWNER)
    if status == 401:
        ctl_bad += 1
        ctl_lines.append(f"{method.upper()} {path} -> 401 with a valid owner token: body={body[:120]!r}")
    else:
        ctl_ok += 1
print(f"  not 401 (the gate let the owner through): {ctl_ok}")
print(f"  401 anyway (broken):                     {ctl_bad}")
for line in ctl_lines[:20]:
    print("    " + line)

logout_status, _ = call("post", "/auth/logout", seed["all_l1"]["token"])
print(f"  POST /auth/logout on a separate live session -> {logout_status} (expected not 401)")
if logout_status == 401:
    ctl_bad += 1

# ------------------------------------------------------------ CONTROL 2
print()
print("--- CONTROL 2: an invented route ------------------------------")
inv_status, _ = call("post", "/pa10/invented/route", OWNER)
inv_anon, _ = call("post", "/pa10/invented/route", None)
print(f"  POST /pa10/invented/route with an owner token -> {inv_status} (expected 404)")
print(f"  POST /pa10/invented/route with no token       -> {inv_anon}")
print("  OBSERVATION, recorded as PA10-F7 and not scored here: an unknown")
print("  route answers 404 to a caller with no token at all, while a known")
print("  route answers 401. The pair tells a stranger which routes exist.")
print("  The OpenAPI document publishes the same list, so this is")
print("  informational, not a hole - but it is the sort of thing that stops")
print("  being informational the day an undocumented route is added.")

# ------------------------------------------------------------ CONTROL 3
print()
print("--- CONTROL 3: the five public routes are the five named ------")
print(f"  declared public: {len(PUBLIC)}   reached and not 401: {len(public_seen)}")
for m, p in sorted(PUBLIC):
    print(f"    {m.upper()} {p}")

print()
print("--------------------------------------------------------------")
if fail_lines:
    print(" OPERATIONS THAT DID NOT REFUSE:")
    for line in fail_lines[:40]:
        print("   " + line)
    if len(fail_lines) > 40:
        print(f"   ... and {len(fail_lines) - 40} more")

ok = (
    failures == 0
    and ctl_bad == 0
    and inv_status == 404
    and len(public_seen) == len(PUBLIC)
)
print(f" Evidence host: {HOST}")
print(f" S2: {'PASS' if ok else 'FAIL'}")
print("=" * 62)
sys.exit(0 if ok else 1)
