#!/usr/bin/env python3
"""Create 695's LiveKit SIP trunk and dispatch rule, mirroring unified's.

    python3 provision-livekit-sip.py            # dry run: shows what it would create
    python3 provision-livekit-sip.py --apply    # creates them (idempotent by name)

WHY
Unified routes an AI-voice call like this:  FreeSWITCH -> LiveKit SIP (127.0.0.1:6060)
-> a SIP inbound trunk accepts it -> a dispatch rule puts the caller in a fresh room
and dispatches the agent named "captain-voice" into it.  695's LiveKit server was
healthy but had NO trunk and NO dispatch rule, so a call handed to it would be
rejected before any agent saw it.

WHAT IT MIRRORS (read from unified's own LiveKit, 21 Sep 2026)
  trunk         "mcm-freeswitch-ai"  numbers [], no auth
  dispatch rule "captain-voice-ai"   individual, room prefix "captain-call-",
                                     agent "captain-voice", restart on failure

ONE DELIBERATE DIFFERENCE: the trunk only accepts calls from 127.0.0.1 and this
server's own public IP - the same restriction unified applies with its address.
Uses this host's own LiveKit key pair, read from /opt/mcm-livekit/secrets/.env and
never printed.  Talks only to http://127.0.0.1:7880.
"""
import base64, hashlib, hmac, json, sys, time, urllib.error, urllib.request

APPLY = "--apply" in sys.argv
OWN_IP = "45.58.113.194"
TRUNK = {"name": "mcm-freeswitch-ai", "numbers": [], "allowed_addresses": ["127.0.0.1", OWN_IP]}
RULE = {"name": "captain-voice-ai",
        "rule": {"dispatch_rule_individual": {"room_prefix": "captain-call-"}},
        "room_config": {"agents": [{"agent_name": "captain-voice"}]}}

env = {}
for line in open("/opt/mcm-livekit/secrets/.env"):
    if "=" in line and not line.startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip("'\"")
KEY, SECRET = env["LIVEKIT_API_KEY"], env["LIVEKIT_API_SECRET"]


def b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def token():
    h = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    p = b64(json.dumps({"iss": KEY, "sub": "provision", "nbf": int(time.time()) - 5, "exp": int(time.time()) + 60,
                        "video": {"roomList": True}, "sip": {"admin": True, "call": True}}).encode())
    return f"{h}.{p}." + b64(hmac.new(SECRET.encode(), f"{h}.{p}".encode(), hashlib.sha256).digest())


def call(method, body):
    req = urllib.request.Request(f"http://127.0.0.1:7880/twirp/livekit.SIP/{method}", data=json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + token(), "Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(req, timeout=10))
    except urllib.error.HTTPError as e:
        sys.exit(f"{method} failed: HTTP {e.code} {e.read()[:200].decode('utf8', 'replace')}")


trunks = call("ListSIPInboundTrunk", {}).get("items", [])
rules = call("ListSIPDispatchRule", {}).get("items", [])
trunk = next((t for t in trunks if t.get("name") == TRUNK["name"]), None)
rule = next((r for r in rules if r.get("name") == RULE["name"]), None)
print(f"trunk '{TRUNK['name']}':        {'exists' if trunk else 'MISSING'}")
print(f"dispatch rule '{RULE['name']}': {'exists' if rule else 'MISSING'}")
if not APPLY:
    print("\ndry run - nothing created. Re-run with --apply.")
    sys.exit(0)

if not trunk:
    res = call("CreateSIPInboundTrunk", {"trunk": TRUNK})
    trunk = res
    print("created trunk:", trunk.get("sipTrunkId") or trunk.get("sip_trunk_id"))
tid = trunk.get("sipTrunkId") or trunk.get("sip_trunk_id")
if not rule:
    res = call("CreateSIPDispatchRule", {"dispatch_rule": {**RULE, "trunk_ids": [tid]}})
    print("created dispatch rule:", res.get("sipDispatchRuleId") or res.get("sip_dispatch_rule_id"))
print("done")
