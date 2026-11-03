#!/usr/bin/env python3
"""MCM_PREVIEW_RING_CAP_V1 - fs-xml-api dialplan_service.py patcher.

A campaign call the agent's browser places (Preview / browser-dialled
Progressive) is bridged to the carrier with leg_timeout=90. FreeSWITCH's
originate counts a 183 with SDP (early media) as success, so leg_timeout stops
applying the moment the carrier sends early media - and from then on nothing
limits how long the call "rings". On 3 Nov 2026 (+919653102407, call
d63e38f8-f5ff-4bb0-a335-502b35cd27e6) the carrier kept one INVITE alive for
3 minutes with 7 x 183, hunting routes: ring, "the person is not answering",
ring again, 4-5 times, until the agent hung up.

This sets bridge_answer_timeout on campaign-tagged outbound calls
(X-CampaignUuid on the agent's INVITE, not a transfer, not on-net), so the
bridge gives up when the far end has not answered N seconds after early media
began (FreeSWITCH logs "Answer timeout hit on ..."). N comes from
MCM_CAMPAIGN_RING_CAP_SECONDS (default 45; 0 turns it off). Ordinary calls are
untouched.

Usage: patch_dialplan.py <dialplan_service.py> --apply|--revert|--check
"""
import sys

MARK = "MCM_PREVIEW_RING_CAP_V1"

FUNC_ANCHOR = "def outbound_dialstring(provider, dest, caller_id):\n"
FUNC_BLOCK = '''# MCM_PREVIEW_RING_CAP_V1:FUNC (3 Nov 2026) - a campaign call may not "ring"
# for ever on early media. leg_timeout only bounds the wait for the FIRST
# 183/180/200: once the carrier sends early media the originate has succeeded
# and nothing limits the ring any more, while the carrier hunts routes under
# the same INVITE (seen: 7 x 183 over 3 minutes on one Preview call). The
# bridge's own answer timer closes that gap for campaign calls only.
def _mcm_ring_cap_seconds():
    try:
        return max(0, int(str(os.environ.get("MCM_CAMPAIGN_RING_CAP_SECONDS", "45")).strip() or "45"))
    except (TypeError, ValueError):
        return 45


CAMPAIGN_RING_CAP_SECONDS = _mcm_ring_cap_seconds()


def campaign_ring_cap_actions(params, onnet=None, transfer=False):
    """bridge_answer_timeout for a campaign call the agent's browser placed."""
    if onnet or transfer or CAMPAIGN_RING_CAP_SECONDS <= 0:
        return []
    campaign = str((params or {}).get("variable_sip_h_X-CampaignUuid") or "").strip()
    if not campaign:
        return []
    return [{"application": "set",
             "data": "bridge_answer_timeout=%d" % CAMPAIGN_RING_CAP_SECONDS}]
# MCM_PREVIEW_RING_CAP_V1:FUNC_END


'''

BRIDGE_ANCHOR = '        {"application": "bridge", "data": onnet or outbound_dialstring(provider, dest, caller_id)},\n'
BRIDGE_BLOCK = '    ] + campaign_ring_cap_actions(params, onnet, transfer) + [  # MCM_PREVIEW_RING_CAP_V1:BRIDGE\n'


def apply(text):
    if MARK in text:
        raise SystemExit("already patched (%s present) - refusing" % MARK)
    if text.count(FUNC_ANCHOR) != 1:
        raise SystemExit("anchor 'def outbound_dialstring' found %d times (want 1) - refusing" % text.count(FUNC_ANCHOR))
    if text.count(BRIDGE_ANCHOR) != 1:
        raise SystemExit("anchor 'bridge ... outbound_dialstring' found %d times (want 1) - refusing" % text.count(BRIDGE_ANCHOR))
    if "def build_user_dialplan(params, user, domain, transfer=False):" not in text:
        raise SystemExit("build_user_dialplan(params, user, domain, transfer=False) not found - refusing")
    if "\nimport os" not in text and "\nimport os," not in text:
        raise SystemExit("dialplan_service.py does not import os - refusing")
    # the bridge anchor must sit inside build_user_dialplan (params/onnet/transfer in scope)
    start = text.index("def build_user_dialplan(params, user, domain, transfer=False):")
    nxt = text.find("\ndef ", start + 10)
    pos = text.index(BRIDGE_ANCHOR)
    if not (start < pos < (nxt if nxt != -1 else len(text))):
        raise SystemExit("the outbound bridge is not inside build_user_dialplan - refusing")
    if "onnet = onnet_leg(" not in text[start:pos]:
        raise SystemExit("no 'onnet = onnet_leg(' before the bridge - refusing")
    text = text.replace(FUNC_ANCHOR, FUNC_BLOCK + FUNC_ANCHOR, 1)
    text = text.replace(BRIDGE_ANCHOR, BRIDGE_BLOCK + BRIDGE_ANCHOR, 1)
    return text


def revert(text):
    if MARK not in text:
        raise SystemExit("not patched - nothing to revert")
    if text.count(FUNC_BLOCK + FUNC_ANCHOR) != 1 or text.count(BRIDGE_BLOCK + BRIDGE_ANCHOR) != 1:
        raise SystemExit("the patched blocks are not where this kit put them - refusing")
    text = text.replace(FUNC_BLOCK + FUNC_ANCHOR, FUNC_ANCHOR, 1)
    text = text.replace(BRIDGE_BLOCK + BRIDGE_ANCHOR, BRIDGE_ANCHOR, 1)
    if MARK in text:
        raise SystemExit("marker still present after revert - refusing")
    return text


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--apply", "--revert", "--check"):
        raise SystemExit(__doc__)
    path, mode = sys.argv[1], sys.argv[2]
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if mode == "--check":
        if MARK in text:
            print("dialplan_service.py: already patched")
            return
        apply(text)
        print("dialplan_service.py: anchors found once each - --apply would patch it")
        return
    out = apply(text) if mode == "--apply" else revert(text)
    with open(path, "w", encoding="utf-8") as f:
        f.write(out)
    print("dialplan_service.py: %s" % ("patched (2 edits)" if mode == "--apply" else "reverted"))


if __name__ == "__main__":
    main()
