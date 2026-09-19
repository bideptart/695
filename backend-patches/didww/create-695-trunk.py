#!/usr/bin/env python3
"""Create the DIDWW voice-in trunk for THIS box, so numbers bought through the
695 portal ring the 695 switch instead of somebody else's.

    python3 backend-patches/didww/create-695-trunk.py

Reads DID_WW_KEY from /var/www/prod/default-api/.env - nothing secret is stored
here. Refuses to create a second trunk if one already points at this box, and
moves NO existing numbers: the 59 DIDs on the account keep routing exactly
where they do today (50 of them to 46 Labs). To make a number ring here,
assign it to the trunk this prints, in the DIDWW portal or via the API.

After it succeeds, put the printed id into DIDWW_VOICE_TRUNK in the same .env
and `pm2 restart default-api`; that is the trunk didHelper.js attaches a newly
purchased number to (dist/helpers/didHelper.js:139).

Written 3 Sep 2026. Kamailio here already trusts DIDWW's four media IPs
(New York, Frankfurt, Miami, Los Angeles) and advertises 45.58.113.194:5060,
so a call sent to this trunk is accepted as it stands.
"""
import json
import re
import sys
import urllib.error
import urllib.request

ENV = "/var/www/prod/default-api/.env"
HOST = "45.58.113.194"
API = "https://api.didww.com/v3/"


def api_key():
    with open(ENV) as f:
        for line in f:
            m = re.match(r'^DID_WW_KEY="?([^"\n]+)"?', line)
            if m:
                return m.group(1)
    sys.exit("DID_WW_KEY not found in " + ENV)


def call(key, method, path, body=None):
    headers = {
        "Api-Key": key,
        "Accept": "application/vnd.api+json",
        "Content-Type": "application/vnd.api+json",
    }
    data = json.dumps(body).encode() if body else None
    req = urllib.request.Request(API + path, headers=headers, method=method, data=data)
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.load(e)
        except Exception:
            return e.code, {}


def main():
    key = api_key()
    code, d = call(key, "GET", "voice_in_trunks?page[size]=50")
    if code != 200:
        sys.exit(f"cannot list trunks ({code}): is this box's IP allowed on the key?")
    for t in d.get("data", []):
        cfg = (t["attributes"].get("configuration") or {}).get("attributes", {})
        if cfg.get("host") == HOST:
            print("already exists:", t["attributes"]["name"], t["id"])
            return
    body = {"data": {"type": "voice_in_trunks", "attributes": {
        "name": "695-ucaas",
        "description": "695 clone switch (" + HOST + ") - created 2026-09-03",
        "capacity_limit": 10,
        "cli_format": "e164",
        "cli_prefix": "+",
        "configuration": {"type": "sip_configurations", "attributes": {
            "host": HOST,
            "port": 5060,
            "transport_protocol_id": 1,          # UDP
            "codec_ids": [9, 7, 6],              # PCMU, PCMA, G729 - what the switch offers
            "rerouting_disconnect_code_ids": [58, 59, 60, 61, 62, 63, 64, 65],
        }},
    }}}
    code, d = call(key, "POST", "voice_in_trunks", body)
    print("create ->", code)
    if "errors" in d:
        for e in d["errors"]:
            print("  ", e.get("source", {}).get("pointer"), e.get("detail"))
        sys.exit(1)
    print("  id:  ", d["data"]["id"])
    print("  name:", d["data"]["attributes"]["name"])
    print("\nnext: DIDWW_VOICE_TRUNK=" + d["data"]["id"] + " in " + ENV + ", then pm2 restart default-api")


if __name__ == "__main__":
    main()
