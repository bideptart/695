#!/usr/bin/env python3
"""MCM_INBOUND_CAMPAIGN_V1 - dialplan part (fs-xml-api, dialplan_service.py).

    python3 patch_dialplan_inbound_campaign.py <dialplan_service.py> --check
    python3 patch_dialplan_inbound_campaign.py <dialplan_service.py> --apply
    python3 patch_dialplan_inbound_campaign.py <dialplan_service.py> --revert

Four edits, each anchored on text that must appear exactly once, each marked;
--revert takes out exactly these four and nothing else. The logic lives in
inbound_campaign.py (installed next to dialplan_service.py); see its header
for the routing rules and the headers.

  glue      helper functions, inserted just above build_inbound_dialplan
  lead      the campaign-callback lookup at the top of build_inbound_dialplan
            becomes rule 2 (a lead of a RUNNING campaign with somebody on
            duty, whatever company number they dialled; the dialled number's
            own campaign always wins). The header-setting block under it is
            unchanged - it already speaks the same dict.
  queue     the QUEUE branch's return: a call landing in a campaign queue is
            tagged with the campaign and the caller, and handed to the
            fallback when the queue script lets go of it unanswered.
  fallback  the public-context dispatch answers FALLBACK_DEST.

What it replaces: campaign_callback_route (6 Sep 2026) matched only a lead
calling the campaign's own caller ID, picked the campaign even when it was
paused or finished, and never checked that anybody was there to answer.
It is no longer called; the function itself is left in the file.
"""
import sys
from pathlib import Path

MARK = "MCM_INBOUND_CAMPAIGN_V1"

GLUE_ANCHOR = "def build_inbound_dialplan(params, did_row, domain, transfer=False):\n"
GLUE = '''# ---------------------------------------------------------------------------
# MCM_INBOUND_CAMPAIGN_V1 (15 Oct 2026): calls from customers reach the
# campaign that owns them. Rules and headers: inbound_campaign.py.
# ---------------------------------------------------------------------------
import inbound_campaign as _mcm_ic  # MCM_INBOUND_CAMPAIGN_V1

_MCM_IC_FALLBACK_DEST = _mcm_ic.FALLBACK_DEST
_MCM_IC_QAS_URL = os.environ.get("QUEUE_AGENT_SERVICE_URL", "http://127.0.0.1:9006").rstrip("/")


def _mcm_ic_queues():
    from queue_media import _queues_collection
    return _queues_collection()


def _mcm_ic_number_rule(did_row, dest):
    """The dialled number's rule as it stands now (a stopped campaign has
    already given the number back)."""
    forward_actions = did_row.get("forward_call_actions")
    if isinstance(forward_actions, str):
        try:
            forward_actions = json.loads(forward_actions)
        except Exception:
            forward_actions = {}
    rule = _as_object(_as_object(_as_object(forward_actions).get("call_handling")).get("business_hours"))
    return campaign_routing_in_force(rule, dest)


def _mcm_ic_deliverable(queue_id):
    """The queue service's read-only "who would be rung now" answer
    (MCM_CAMPAIGN_DELIVERY_V1), or None. Never the /agents call: that one
    records an offer."""
    import urllib.request
    from urllib.parse import quote as _q
    try:
        url = "%s/api/callcenter/queues/%s/deliverable" % (_MCM_IC_QAS_URL, _q(str(queue_id), safe=""))
        with urllib.request.urlopen(url, timeout=1.0) as res:
            return json.loads(res.read().decode("utf-8") or "{}")
    except Exception as e:
        log("warn", "inbound campaign: queue service not asked: %s" % str(e)[:120], queue=str(queue_id))
        return None


def _mcm_ic_previous_rule(queue_id):
    """The rule a number had before the campaign behind this queue took it."""
    try:
        queues = _mcm_ic_queues()
        if queues is None:
            return None
        doc = queues.database["campaigns"].find_one(
            {"queue_uuid": str(queue_id)}, {"settings.inbound.previous_business_hours": 1})
        return _as_object(_as_object(_as_object(doc).get("settings")).get("inbound")).get("previous_business_hours")
    except Exception:
        return None


def _mcm_ic_lead_route(params, dest, caller, did_row):
    """Rule 2, or None. Never raises: a lookup that fails keeps the number's
    own rule."""
    if str(params.get("variable_mcm_ic_skip_lead") or "").strip() == "1":
        return None
    try:
        queues = _mcm_ic_queues()
        if queues is None:
            return None
        found = _mcm_ic.lead_route(dest, caller, did_row, queues, _mcm_ic_number_rule(did_row, dest),
                                   _mcm_ic_deliverable, log=log)
        if found:
            log("info", "inbound campaign: a lead called, sending them to their campaign",
                mark=_mcm_ic.MARK, did=dest, caller=caller, campaign=found["campaign_uuid"],
                campaign_name=found["campaign_name"], queue=found["queue_uuid"],
                lead=found["campaign_number_uuid"])
        return found
    except Exception as e:
        log("warn", "inbound campaign: lead lookup failed, using the number's rule: %s" % str(e)[:160],
            did=dest)
        return None


def _mcm_ic_queue_actions(params, dest, queue_id, db_name, callback, callback_headers):
    """(head, tail) dialplan actions for a call entering a queue from the
    public side: the campaign's identity and the fallback when the queue is a
    campaign's; ([], []) for every other queue."""
    caller = params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or ""
    try:
        if callback and callback_headers:
            route = _mcm_ic.ROUTE_LEAD
            identity = {"vip": False}
            fallback = _mcm_ic.fallback_value(route, dest, "")
            head = _mcm_ic.header_actions(identity, caller, route, time.time(), already_tagged=True)
        else:
            queues = _mcm_ic_queues()
            if queues is None:
                return [], []
            identity = _mcm_ic.campaign_identity(queue_id, caller, db_name, queues, _mcm_ic_previous_rule)
            if not identity:
                return [], []
            route = _mcm_ic.ROUTE_NUMBER
            fallback = _mcm_ic.fallback_value(route, dest, identity.get("fallback_ext"))
            head = _mcm_ic.header_actions(identity, caller, route, time.time())
        log("info", "inbound campaign call", mark=_mcm_ic.MARK, route=route, did=dest, caller=caller,
            queue=str(queue_id), campaign=str(identity.get("campaign_uuid") or (callback or {}).get("campaign_uuid") or ""),
            contact_type=str(identity.get("contact_type") or "LEAD"),
            lead=str(identity.get("campaign_number_uuid") or (callback or {}).get("campaign_number_uuid") or ""),
            fallback=fallback or "none")
        return head + _mcm_ic.head_fallback_actions(fallback), _mcm_ic.tail_actions(fallback)
    except Exception as e:
        log("warn", "inbound campaign: call not tagged: %s" % str(e)[:160], did=dest, queue=str(queue_id))
        return [], []


def _mcm_ic_fallback_dialplan(params):
    """The answer for FALLBACK_DEST: the queue script let the caller go."""
    variables = {k[len("variable_"):]: v for k, v in params.items() if k.startswith("variable_")}
    kind, value, why = _mcm_ic.fallback_plan(variables)
    company_uuid = str(variables.get("company_uuid") or "")
    domain = str(variables.get("sip_h_X-Domain") or "")
    log("info", "inbound campaign fallback", mark=_mcm_ic.MARK, action=kind, value=value, why=why,
        company=company_uuid)
    if kind == "voicemail":
        actions = [
            {"application": "set", "data": "mcm_ic_fallback_done=1"},
            {"application": "set", "data": "sip_h_X-Domain=%s" % domain},
            {"application": "set", "data": "company_uuid=%s" % company_uuid},
            {"application": "set", "data": "accountcode=%s" % company_uuid},
            {"application": "set", "data": "vm_target_extension=%s" % value},
            {"application": "answer", "data": ""},
        ] + person_greeting_actions(company_uuid, value) + voicemail_limit_actions(company_uuid) + [
            {"application": "lua", "data": FS_SCRIPTS + "save-voicemail.lua"},
        ]
    elif kind == "number":
        actions = [
            {"application": "set", "data": "mcm_ic_fallback_done=1"},
            {"application": "set", "data": "mcm_ic_skip_lead=1"},
            {"application": "unset", "data": "mcm_ic_fallback"},
        ] + _mcm_ic.unset_header_actions() + [
            {"application": "transfer", "data": "%s XML public" % value},
        ]
    else:
        actions = [{"application": "hangup", "data": "NORMAL_CLEARING"}]
    return build_internal_xml("public", _MCM_IC_FALLBACK_DEST, actions)


'''

LEAD_ANCHOR = (
    '    callback = None if transfer else campaign_callback_route(\n'
    '        dest, params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or "", did_row)\n'
)
LEAD_NEW = (
    '    # MCM_INBOUND_CAMPAIGN_V1: rule 2 - a lead of a RUNNING campaign with somebody\n'
    '    # on duty, whatever company number they dialled (the number\'s own campaign wins).\n'
    '    callback = None if transfer else _mcm_ic_lead_route(\n'
    '        params, dest, params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or "", did_row)\n'
)

QUEUE_ANCHOR = (
    '        return build_internal_xml("public", f"queue-{dest}", channel_guard + campaign_callback_headers + actions)\n'
)
QUEUE_NEW = (
    '        # MCM_INBOUND_CAMPAIGN_V1: a campaign queue tags the call and never lets\n'
    '        # an unanswered caller go in silence.\n'
    '        _mcm_ic_head, _mcm_ic_tail = _mcm_ic_queue_actions(\n'
    '            params, dest, route_value, db_name, callback, campaign_callback_headers)\n'
    '        return build_internal_xml("public", f"queue-{dest}",\n'
    '                                  channel_guard + campaign_callback_headers + _mcm_ic_head + actions + _mcm_ic_tail)\n'
)

FALLBACK_ANCHOR = (
    '        elif context == "public" or (not context and dest):\n'
    '            did_row = lookup_did(dest)\n'
)
FALLBACK_NEW = (
    '        elif (context == "public" or (not context and dest)) and dest == _MCM_IC_FALLBACK_DEST:\n'
    '            response = _mcm_ic_fallback_dialplan(params)  # MCM_INBOUND_CAMPAIGN_V1\n'
    '        elif context == "public" or (not context and dest):\n'
    '            did_row = lookup_did(dest)\n'
)

EDITS = [
    ("glue", GLUE_ANCHOR, GLUE + GLUE_ANCHOR),
    ("lead", LEAD_ANCHOR, LEAD_NEW),
    ("queue", QUEUE_ANCHOR, QUEUE_NEW),
    ("fallback", FALLBACK_ANCHOR, FALLBACK_NEW),
]

# What the glue relies on already being in dialplan_service.py.
REQUIRED = [
    "def campaign_routing_in_force(",
    "def _as_object(",
    "def person_greeting_actions(",
    "def voicemail_limit_actions(",
    "def build_internal_xml(",
    "FS_SCRIPTS",
    "import json",
    "import time",
    "import os",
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
        print("   dialplan_service.py: reverted (4 edits)")
        return 0

    if MARK in text:
        print("   dialplan_service.py: already patched")
        return 0
    missing = [r for r in REQUIRED if r not in text]
    if missing:
        print("STOPPING: dialplan_service.py lacks %s - not the build this patch was written for" % ", ".join(missing))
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
        print("   dialplan_service.py: would patch (4 edits: glue, lead, queue, fallback; compiles)")
        return 0
    path.write_text(out, encoding="utf-8")
    print("   dialplan_service.py: patched (4 edits)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
