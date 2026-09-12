#!/usr/bin/env python3
"""Call waiting: a second call to someone already on one, and groups that skip busy members.

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py
Companion module (copy beside it first):
    call_waiting.py  -> /opt/fs-xml-api-1.2.5/call_waiting.py

What the reference does (10 Sep 2026)
-------------------------------------
A person chooses what happens when a call reaches them while they are already
on one: "call waiting" (the second call rings their devices as a second call -
the default, and what every device here did until now) or "send it somewhere"
(their voicemail unless they picked another destination). A group has a
"call waiting for members" switch: with it off, a member already on a call is
left out of that ring, so the call reaches whoever is free.

How
---
1. `person_call_plan` takes the person's domain and, after presence, the block
   list, forward-all, do-not-disturb and personal hours (all of which decide
   the call before it rings), asks the switch whether the person has a live
   conversation on any device (call_waiting.person_on_call: `show channels`,
   matched on presence_id `<login>@<domain>`). `call_forwarding.busy_action`
   {enabled, type, value, ...} - the same block shape as every other rule on
   the record - says where the call goes. Off or missing = call waiting.
2. The two call sites that act on a reroute pass the domain: the inbound
   EXTENSION branch and the extension-to-extension branch. The transfer
   fallback site only reads the after-ring rule and is left alone.
3. `department_record` reads `forward_call_actions.call_handling.call_waiting`
   (default on); the DEPARTMENT branch leaves members on a call out of the
   bridge when it is off, and lands on the group's fallback when that empties
   the ring (marked `call_blocked=group-busy` for the log).

Fail-open everywhere: an unreachable event socket, a missing domain or an
unreadable rule means the call rings exactly as today.

Apply / check
-------------
    python3 patch_call_waiting.py --check [DIALPLAN_PATH]
    python3 patch_call_waiting.py [DIALPLAN_PATH]
Idempotent, asserts each anchor once, backs up, py_compiles the result.
"""
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
MARK = "call_waiting import"

IMPORT_ANCHOR = "from mwi import (mailbox_accounts, handset_logins, sweep_counts, unread_count,\n"
IMPORT_NEW = ("from call_waiting import person_on_call, on_call_extensions  # call waiting (10 Sep 2026)\n"
              + IMPORT_ANCHOR)

HELPER_ANCHOR = "def person_call_plan(record, own_ext, company_seconds, internal=False, caller=None):\n"
HELPER_NEW = '''def busy_action_route(forwarding, own_ext):
    """Where a call goes while this person is already on one, or None for
    call waiting (the default). `call_forwarding.busy_action` is the same
    {enabled, type, value, ...} block every other rule on the record uses;
    switched on with no usable destination means the person's own voicemail."""
    try:
        busy = _person_dict(_person_dict(forwarding).get("busy_action"))
        if not busy.get("enabled"):
            return None
        route = person_route(busy, own_ext)
        if not route or (route["type"] == "EXTENSION" and route["value"] == own_ext):
            route = _own_voicemail(own_ext)
        return route
    except Exception:
        return None


def person_call_plan(record, own_ext, company_seconds, internal=False, caller=None, domain=None):
'''

RULE_ANCHOR = "    # 4. The call rings. Which devices, in what order, for how long, and what\n"
RULE_NEW = '''    # 3.5 Already on a call. Call waiting (the default) lets this one ring the
    # person's devices as a second call; the other choice sends it where the
    # person said. Judged against the switch's live channels by presence id,
    # so a conversation on the desk phone counts as much as one in the
    # browser. No domain, or a switch that will not answer, means "not busy".
    busy_route = busy_action_route(forwarding, own_ext)
    if busy_route and domain and person_on_call(own_ext, domain, log=log):
        plan["reroute"], plan["rule"] = busy_route, "on another call (call waiting off)"
        return plan

''' + RULE_ANCHOR

INTERNAL_ANCHOR = '''                internal_plan = person_call_plan(
                    person_record(company_uuid, dest_clean), dest_clean, ring_seconds,
                    internal=True)
'''
INTERNAL_NEW = '''                internal_plan = person_call_plan(
                    person_record(company_uuid, dest_clean), dest_clean, ring_seconds,
                    internal=True, domain=domain)
'''

INBOUND_ANCHOR = '''            plan = person_call_plan(person_record(company_uuid, own_ext), own_ext,
                                    company_ring_seconds(db_name, company_uuid),
                                    caller=("" if transfer else (params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or "")))
'''
INBOUND_NEW = '''            plan = person_call_plan(person_record(company_uuid, own_ext), own_ext,
                                    company_ring_seconds(db_name, company_uuid),
                                    caller=("" if transfer else (params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or "")),
                                    domain=domain)
'''

GROUP_REC_ANCHOR = '''        "strategy": str(settings.get("ring_strategy") or "ring_all").strip().lower(),
    }
'''
GROUP_REC_NEW = '''        "strategy": str(settings.get("ring_strategy") or "ring_all").strip().lower(),
        # "Call waiting for members": off leaves a member already on a call
        # out of the ring. Anything but an explicit off is on (today's way).
        "call_waiting": handling.get("call_waiting") not in (False, 0, "false", "FALSE", "0", "NO", "no", "off"),
    }
'''

MEMBERS_ANCHOR = '''        members = (group or {}).get("extensions") or []
'''
MEMBERS_NEW = '''        members = (group or {}).get("extensions") or []

        # Call waiting for members (group setting, default on). Off: a member
        # already on a call is left out of this ring so the call reaches whoever
        # is free, and when that is nobody the caller lands on the group's
        # fallback rather than ringing a busy phone. Asked of the switch once,
        # for the whole roster; an unanswered question rings everybody.
        group_all_busy = False
        if members and group and group.get("call_waiting") is False:
            busy_members = on_call_extensions(members, domain, log=log)
            if busy_members:
                log("info", "members on a call left out of the ring", did=dest, group=group_name,
                    busy=",".join(sorted(busy_members)), remaining=len(members) - len(busy_members))
                members = [m for m in members if m not in busy_members]
                group_all_busy = not members
'''

EMPTY_ANCHOR = '''            log("warn", "group has no members to ring", did=dest,
                group=route_value, name=group_name)
            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": "call_blocked=group-empty"},
'''
EMPTY_NEW = '''            if group_all_busy:
                log("info", "every member is on a call, using the group's fallback", did=dest,
                    group=route_value, name=group_name)
            else:
                log("warn", "group has no members to ring", did=dest,
                    group=route_value, name=group_name)
            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": "call_blocked=" + ("group-busy" if group_all_busy else "group-empty")},
'''

EDITS = (
    ("import", IMPORT_ANCHOR, IMPORT_NEW),
    ("person_call_plan def + helper", HELPER_ANCHOR, HELPER_NEW),
    ("rule before step 4", RULE_ANCHOR, RULE_NEW),
    ("internal call site", INTERNAL_ANCHOR, INTERNAL_NEW),
    ("inbound call site", INBOUND_ANCHOR, INBOUND_NEW),
    ("department_record", GROUP_REC_ANCHOR, GROUP_REC_NEW),
    ("group members", MEMBERS_ANCHOR, MEMBERS_NEW),
    ("group empty branch", EMPTY_ANCHOR, EMPTY_NEW),
)


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    target = args[0] if args else DEFAULT_TARGET
    src = open(target, encoding="utf-8").read()
    if MARK in src:
        print("already applied:", target)
        return 0
    for name, anchor, _ in EDITS:
        n = src.count(anchor)
        if n != 1:
            raise SystemExit("ABORT: anchor '%s' found %d times (need exactly 1)" % (name, n))
        print("  [ ok ] %s" % name)
    out = src
    for _, anchor, new in EDITS:
        out = out.replace(anchor, new, 1)
    module = os.path.join(os.path.dirname(os.path.abspath(target)), "call_waiting.py")
    if not os.path.exists(module):
        print("  [warn] %s is not beside the router yet - copy it before restarting" % module)
    if check_only:
        print("CHECK OK: %d edits would apply, %+d bytes" % (len(EDITS), len(out) - len(src)))
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-callwaiting-%s" % (target, stamp)
    shutil.copy2(target, backup)
    open(target, "w", encoding="utf-8").write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied; backup at", backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
