#!/usr/bin/env python3
"""A menu key can say what the caller needs: "press 2 for Spanish".

Step 4 of queue routing. The menu editor stores a key that needs a skill as
type QUEUE with value "<queue uuid>~<skill id>" (the menu renderer passes the
value through verbatim as `transfer <value> XML queue`, so nothing in that
black box has to change). This makes the transfer branch split the value:
the queue uuid routes as before, and the skill id is set on the call as
cc_selected_skill for callcenter-queue.lua to hand to the agent picker.

A value without "~" is exactly today's behaviour.

Idempotent. Usage: patch_menu_skill.py /opt/fs-xml-api-1.2.5/dialplan_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/fs-xml-api-1.2.5/dialplan_service.py"
src = open(PATH).read()
if "MENU_SKILL_SEPARATOR" in src:
    print("already applied")
    sys.exit(0)


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


replace_once(
    '''def build_transfer_dialplan(params, context, dest, domain):
    """A call a menu key (or a department failover) transferred into one of
    the TRANSFER_CONTEXTS. Routed by the inbound builder as if a number pointed
    straight at the target; see the note above."""
    route_type = TRANSFER_CONTEXTS.get(context)
    value = str(dest or "").strip()
''',
    '''# A menu key that also says what the caller needs ("press 2 for Spanish")
# carries the skill after this separator: "<queue uuid>~<skill id>". The
# renderer passes the value through verbatim, so the split happens here.
MENU_SKILL_SEPARATOR = "~"


def split_menu_skill(value):
    """("<queue uuid>", "<skill id>") from a menu key's value; skill "" when
    the key does not ask for one. Only the first separator counts."""
    text = str(value or "").strip()
    if MENU_SKILL_SEPARATOR not in text:
        return text, ""
    target, skill = text.split(MENU_SKILL_SEPARATOR, 1)
    return target.strip(), skill.strip()


def build_transfer_dialplan(params, context, dest, domain):
    """A call a menu key (or a department failover) transferred into one of
    the TRANSFER_CONTEXTS. Routed by the inbound builder as if a number pointed
    straight at the target; see the note above."""
    route_type = TRANSFER_CONTEXTS.get(context)
    value, selected_skill = split_menu_skill(dest)
    if selected_skill and route_type != "QUEUE":
        # Only a queue can act on a skill; anything else routes on the target alone.
        selected_skill = ""
''',
    "split",
)

replace_once(
    '''    route = {"type": route_type, "value": value, "label": forward_name, "name": forward_name}
''',
    '''    route = {"type": route_type, "value": value, "label": forward_name, "name": forward_name}
    if selected_skill:
        route["selected_skill"] = selected_skill
''',
    "route",
)

replace_once(
    '''            {"application": "set", "data": f"sip_h_X-Queue={route_value}"},
            {"application": "set", "data": f"cc_queue_name={queue_name}"},
            {"application": "set", "data": f"cc_queue_exten={queue_exten}"},
''',
    '''            {"application": "set", "data": f"sip_h_X-Queue={route_value}"},
            {"application": "set", "data": f"cc_queue_name={queue_name}"},
            {"application": "set", "data": f"cc_queue_exten={queue_exten}"},
        ] + ([
            # The caller chose this on the menu; the script hands it to the
            # picker, which requires it for this call on top of the queue's own skills.
            {"application": "set", "data": "cc_selected_skill=%s" % str(biz_hours.get("selected_skill") or "").strip()},
        ] if str(biz_hours.get("selected_skill") or "").strip() else []) + [
''',
    "queue actions",
)

replace_once(
    '''    log("info", "menu key transfer", context=context, route_type=route_type, value=value,
        did=original_did, company=company_uuid)
''',
    '''    log("info", "menu key transfer", context=context, route_type=route_type, value=value,
        did=original_did, company=company_uuid, selected_skill=selected_skill or "")
''',
    "log",
)

open(PATH, "w").write(src)
print("applied")
