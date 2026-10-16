#!/usr/bin/env python3
"""MCM_SIP_CALL_AUTH_V1 - FreeSWITCH side of the SIP call-auth kit.

Makes the "internal" sofia profile (127.0.0.1:5066, the one Kamailio hands
every user INVITE to) challenge initial INVITEs with digest auth.

Why it is needed: the profile already has auth-calls=true, but also
apply-inbound-acl=sipcore, and acl "sipcore" allows 127.0.0.1/32. Kamailio
relays from 127.0.0.1, so mod_sofia logs "IP 127.0.0.1 Approved by acl
sipcore. Access Granted." and never challenges: an unregistered device on the
internet can call as any extension of any company.

The change: the internal profile gets its own ACL list, "mcm_users_digest",
default deny with an explicit deny of 127.0.0.1/32. With auth-calls=true a
deny verdict means "fall back to digest auth" (sofia.c), so every initial
INVITE from a user is answered 407 and has to come back with credentials.

Untouched on purpose:
  * profile "inbound" (127.0.0.1:4066, carriers via Kamailio group 1) keeps
    apply-inbound-acl=sipcore - carriers authenticate by source IP at Kamailio.
  * profile "external-carrier" (5080) keeps sipcore and auth-calls=false.
  * list "sipcore" itself is unchanged (both of the above still use it).
  * calls FreeSWITCH places (to users, campaigns, park ring-back, transfers,
    queue/agent legs) - they leave FreeSWITCH, they are not received by it.

Usage:
  patch_fs.py --sofia IN --acl IN --sofia-out OUT --acl-out OUT
Exit 0 = patched (or already patched), 2 = anchor not found (nothing written).
"""
import argparse
import re
import sys
import xml.etree.ElementTree as ET

MARK = "MCM_SIP_CALL_AUTH_V1"
LIST = "mcm_users_digest"

ACL_BLOCK = f"""    <!-- {MARK}: ACL of the "internal" sofia profile ONLY.
         Kamailio relays every user request from 127.0.0.1, so this list must
         never allow 127.0.0.1: with auth-calls=true a deny here means "fall
         back to digest auth", i.e. every initial INVITE from a phone or a
         browser is challenged (407) and must carry the user's password.
         Carriers are not affected: they arrive on profile "inbound", which
         keeps list "sipcore". Roll back: apply-sip-call-auth.sh restore STAMP
         (no double hyphen may appear inside an XML comment). -->
    <list name="{LIST}" default="deny">
      <node type="deny" cidr="127.0.0.1/32"/>
    </list>
"""


def patch_acl(text):
    if f'name="{LIST}"' in text:
        return text, "already"
    m = re.search(r"<network-lists>\s*\n", text)
    if not m:
        raise ValueError("acl.conf.xml: <network-lists> not found")
    return text[:m.end()] + ACL_BLOCK + text[m.end():], "patched"


def patch_sofia(text):
    m = re.search(r'<profile name="internal">.*?</profile>', text, re.S)
    if not m:
        raise ValueError('sofia.conf.xml: <profile name="internal"> not found')
    prof = m.group(0)
    if f'name="apply-inbound-acl" value="{LIST}"' in prof:
        return text, "already"
    pat = re.compile(r'([ \t]*)<param name="apply-inbound-acl" value="sipcore"/>')
    hits = pat.findall(prof)
    if len(hits) != 1:
        raise ValueError("sofia.conf.xml: expected exactly one apply-inbound-acl=sipcore "
                         f"in the internal profile, found {len(hits)}")
    def repl(mm):
        ind = mm.group(1)
        return (f'{ind}<!-- {MARK}: was value="sipcore" (allows 127.0.0.1 = Kamailio, so\n'
                f'{ind}     no INVITE was ever challenged). Own list, default deny =\n'
                f'{ind}     digest auth for every initial INVITE (auth-calls=true below). -->\n'
                f'{ind}<param name="apply-inbound-acl" value="{LIST}"/>')
    new_prof = pat.sub(repl, prof, count=1)
    if 'name="auth-calls" value="true"' not in new_prof:
        raise ValueError("sofia.conf.xml: internal profile does not have auth-calls=true; "
                         "this kit assumes it does - stop and look")
    return text[:m.start()] + new_prof + text[m.end():], "patched"


def well_formed(text, what):
    try:
        ET.fromstring(text)
    except ET.ParseError as e:
        raise ValueError(f"{what}: not well-formed XML after patch: {e}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sofia", required=True)
    ap.add_argument("--acl", required=True)
    ap.add_argument("--sofia-out", required=True)
    ap.add_argument("--acl-out", required=True)
    a = ap.parse_args()
    try:
        sofia = open(a.sofia).read()
        acl = open(a.acl).read()
        well_formed(sofia, "sofia.conf.xml (input)")
        well_formed(acl, "acl.conf.xml (input)")
        new_acl, s1 = patch_acl(acl)
        new_sofia, s2 = patch_sofia(sofia)
        well_formed(new_acl, "acl.conf.xml")
        well_formed(new_sofia, "sofia.conf.xml")
        # the list the profile names must exist in the acl file we ship
        lists = {e.get("name") for e in ET.fromstring(new_acl).iter("list")}
        if LIST not in lists or "sipcore" not in lists:
            raise ValueError(f"acl.conf.xml: lists after patch = {sorted(lists)}")
    except (OSError, ValueError) as e:
        print(f"patch_fs: FAIL {e}", file=sys.stderr)
        return 2
    open(a.acl_out, "w").write(new_acl)
    open(a.sofia_out, "w").write(new_sofia)
    print(f"patch_fs: acl.conf.xml {s1}, sofia.conf.xml {s2}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
