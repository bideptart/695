#!/usr/bin/env python3
"""MCM_INBOUND_DELIVERY_V2 - identity part (fs-xml-api, dialplan_service.py).

    python3 patch_dialplan_lead_identity.py <dialplan_service.py> --check
    python3 patch_dialplan_lead_identity.py <dialplan_service.py> --apply
    python3 patch_dialplan_lead_identity.py <dialplan_service.py> --revert

Three edits, all inside MCM_INBOUND_CAMPAIGN_V1's glue (V1 must be applied
first), each anchored on text that must appear exactly once, each marked;
--revert takes out exactly these three and gives back the file byte for byte.
The logic lives in inbound_lead_identity.py (installed next to
dialplan_service.py).

  glue      after V1's "import inbound_campaign as _mcm_ic": import the module
            (a failed import = today's behaviour, logged), add its four
            headers to the list the LEAD fallback unsets, and two never-raise
            helpers.
  enrich    V1's NUMBER route: the identity of a caller who is a lead of any
            campaign of the company gets that campaign (LEAD).
  headers   both routes: X-LeadCampaignUuid / -Name, X-LeadRowUuid,
            X-LeadContactName are added to the caller's channel (FreeSWITCH
            copies sip_h_* onto every agent INVITE).
"""
import sys
from pathlib import Path

MARK = "MCM_INBOUND_DELIVERY_V2"
NEEDS = "MCM_INBOUND_CAMPAIGN_V1"

GLUE_ANCHOR = "import inbound_campaign as _mcm_ic  # MCM_INBOUND_CAMPAIGN_V1\n"
GLUE = '''
# MCM_INBOUND_DELIVERY_V2 (19 Oct 2026): a lead of ANY campaign of the company is
# shown to the agent as a lead, with the campaign they belong to. Rules and
# headers: inbound_lead_identity.py. A failed import is today's behaviour.
try:  # MCM_INBOUND_DELIVERY_V2
    import inbound_lead_identity as _mcm_ild
    _mcm_ic.HEADERS = tuple(_mcm_ic.HEADERS) + tuple(
        h for h in _mcm_ild.LEAD_HEADERS if h not in _mcm_ic.HEADERS)
except Exception as _mcm_ild_exc:  # MCM_INBOUND_DELIVERY_V2
    _mcm_ild = None
    log("warn", "MCM_INBOUND_DELIVERY_V2 module not loaded: %s" % str(_mcm_ild_exc)[:160])


def _mcm_ild_enrich(identity, queues, db_name, caller):
    """MCM_INBOUND_DELIVERY_V2: V1's identity plus the lead's own campaign.
    Never raises; any failure gives the identity back unchanged."""
    if _mcm_ild is None:
        return identity
    try:
        out = _mcm_ild.enrich(identity, queues, db_name, caller, log=log)
        if isinstance(out, dict) and out.get("lead_other_campaign"):
            log("info", "inbound campaign: the caller is a lead of another campaign", mark=_mcm_ild.MARK,
                caller=caller, campaign=str(identity.get("campaign_uuid") or ""),
                lead_campaign=out.get("lead_campaign_uuid"), lead_campaign_name=out.get("lead_campaign_name"),
                lead_campaign_status=out.get("lead_campaign_status"), lead_row=out.get("lead_row_uuid"))
        return out if isinstance(out, dict) else identity
    except Exception as e:
        log("warn", "inbound campaign: lead lookup skipped: %s" % str(e)[:160], mark="MCM_INBOUND_DELIVERY_V2")
        return identity


def _mcm_ild_headers(identity, callback):
    """MCM_INBOUND_DELIVERY_V2: X-LeadCampaignUuid / -Name, X-LeadRowUuid,
    X-LeadContactName for the caller's channel, or []. Never raises."""
    if _mcm_ild is None:
        return []
    try:
        return _mcm_ild.lead_header_actions(identity, callback)
    except Exception as e:
        log("warn", "inbound campaign: lead headers skipped: %s" % str(e)[:160], mark="MCM_INBOUND_DELIVERY_V2")
        return []
'''

ENRICH_ANCHOR = (
    "            identity = _mcm_ic.campaign_identity(queue_id, caller, db_name, queues, _mcm_ic_previous_rule)\n"
    "            if not identity:\n"
    "                return [], []\n"
)
ENRICH_NEW = ENRICH_ANCHOR + (
    "            identity = _mcm_ild_enrich(identity, queues, db_name, caller)  # MCM_INBOUND_DELIVERY_V2\n"
)

HEADERS_ANCHOR = (
    "        return head + _mcm_ic.head_fallback_actions(fallback), _mcm_ic.tail_actions(fallback)\n"
)
HEADERS_NEW = (
    "        head = head + _mcm_ild_headers(identity, callback)  # MCM_INBOUND_DELIVERY_V2\n"
) + HEADERS_ANCHOR

EDITS = [
    ("glue", GLUE_ANCHOR, GLUE_ANCHOR + GLUE),
    ("enrich", ENRICH_ANCHOR, ENRICH_NEW),
    ("headers", HEADERS_ANCHOR, HEADERS_NEW),
]

REQUIRED = [
    NEEDS,
    "def _mcm_ic_queue_actions(params, dest, queue_id, db_name, callback, callback_headers):",
    "def log(",
]


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    path, mode = Path(sys.argv[1]), sys.argv[2]
    text = path.read_text(encoding="utf-8")

    if mode == "--revert":
        if MARK not in text:
            print("   dialplan_service.py: not patched - nothing to revert")
            return 0
        out = text
        for name, anchor, new in EDITS:
            if out.count(new) != 1:
                print("STOPPING: edit '%s' is not there exactly once - cannot take it out" % name)
                return 1
            out = out.replace(new, anchor, 1)
        if MARK in out:
            print("STOPPING: the marker is still present after taking the edits out")
            return 1
        path.write_text(out, encoding="utf-8")
        print("   dialplan_service.py: reverted (3 edits)")
        return 0

    if MARK in text:
        print("   dialplan_service.py: already patched")
        return 0
    missing = [r for r in REQUIRED if r not in text]
    if missing:
        print("STOPPING: dialplan_service.py lacks %s - apply MCM_INBOUND_CAMPAIGN_V1 first" % ", ".join(missing))
        return 1
    out = text
    for name, anchor, new in EDITS:
        n = out.count(anchor)
        if n != 1:
            print("STOPPING: anchor '%s' found %d times, expected 1 - not the build this patch was written for" % (name, n))
            return 1
        out = out.replace(anchor, new, 1)
    try:
        compile(out, str(path), "exec")
    except SyntaxError as e:
        print("STOPPING: the patched file does not compile: %s" % e)
        return 1
    if mode == "--check":
        print("   dialplan_service.py: would patch (3 edits: glue, enrich, headers; compiles)")
        return 0
    path.write_text(out, encoding="utf-8")
    print("   dialplan_service.py: patched (3 edits)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
