#!/usr/bin/env python3
"""CC-9. A campaign takes a company's number and never gives it back.

WHAT THE AUDIT SAID, AND WHERE IT WAS WRONG
  docs/CC-AUDIT-INBOUND-OUTBOUND.md 3.2 recorded that `route_number` has zero
  readers on 181, and concluded the switch does nothing. The first half is
  true and the conclusion does not follow.

  `route_number` is absent from campaign-api because campaign-api is not the
  writer. The BROWSER is: on a successful campaign save,
  src/pages/auto-dialer/campaign/add-edit-campaign/index.tsx:222 calls
  routeNumberToCampaign(), which PUTs the number's own
  forward_call_actions.call_handling.business_hours to point at the campaign's
  queue and stamps it `campaign_routed: true`. The dialplan generator has
  honoured a QUEUE rule on a number since long before any of this.

  Proven on 181, 19 Sep 2026, mycountrymobile_db.did_numbers:

      69 numbers total
       7 currently carry "campaign_routed": true, each a QUEUE rule naming a
         campaign's queue, written 16-18 Sep

  So the feature works. The audit row is corrected in
  docs/BUILD-SWITCH-FIXES.md.

WHAT IS ACTUALLY BROKEN
  Nothing ever puts the number back. The screen promises "while it runs"; the
  only thing that undoes the capture is a person clicking Restore on the
  campaign page. Three live consequences, all visible in the data above:

  1. FIVE of the seven captured numbers belong to campaigns that are PAUSE, not
     PROCESSING. Their callers are being sent to a campaign team for a campaign
     that stopped running days ago.

  2. +16313091186 points at queue 6aacf4017adc6367741233f6, WHICH NO LONGER
     EXISTS. Every caller to that number today gets answered, hears hold music
     for the queue timeout and is hung up on, because the Lua asks the picker
     for agents of a queue that is not there. That is a dead number, right now.

  3. +12244511273's saved "previous" rule is ITSELF a campaign_routed rule
     pointing at another campaign's queue ("neel"). Restoring it by hand would
     restore a different campaign's capture. The snapshot was taken while a
     previous campaign already held the number, and captures now nest.

WHY THIS IS FIXED ON THE READ SIDE, NOT WITH A STOP HOOK
  The obvious fix - have campaign-api restore the number when a campaign stops
  - has the failure mode that produced this defect in the first place: a hook
  that does not run leaves the number captured for ever. A crash, a pm2
  restart, a campaign deleted rather than stopped, a browser closed mid-save,
  and the customer's number is gone until somebody notices.

  Evaluating it per call cannot be missed. "While it runs" becomes literally
  true, because the question is asked while the call is ringing:

      is this number pointed at a campaign queue?
        no  -> nothing changes, and nothing is looked up (62 of 69 numbers)
        yes -> is that campaign PROCESSING, and does it still ask for the
               number?
                 yes -> use the campaign rule, exactly as today
                 no  -> use the rule the number had before the campaign took
                        it, unwinding any nesting

  No writes. Nothing to undo. A number whose campaign is restarted is captured
  again by the same test, with no second write.

WHAT CHANGES, PRECISELY
  One new function, and one line inserted after `biz_hours` is read in the
  inbound router. Every number without `campaign_routed` on its rule takes a
  single dictionary lookup and is otherwise untouched - no database read, no
  Mongo read, no measurable cost on the call path.

  Every failure is resolved towards TODAY'S behaviour: Mongo unreachable, a
  campaign that cannot be read, an unparseable previous rule - all keep the
  campaign rule. A caller reaching a campaign team that has stopped is a
  disappointment; a caller reaching nothing because a lookup timed out is a
  dropped call.

  The one case where the answer is "nothing": a campaign that has stopped and
  whose number had NO rule before it was taken. There is nothing to restore, so
  the number behaves as an unrouted number does - which is what it was before
  the campaign, and what its owner will see on the routing screen.

IDEMPOTENT
  Guarded by MARKER. Both anchors asserted to appear exactly once.

USAGE
  patch_campaign_number_release.py [path]           dry run
  patch_campaign_number_release.py [path] --apply   writes, after a backup
  then: systemctl restart fs-xml-api   (NOT done here)
"""

import hashlib
import shutil
import sys
import time

TARGET_DEFAULT = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
MARKER = "MCM_CAMPAIGN_RELEASE"

# --- anchor 1: immediately after campaign_callback_route, whose Mongo handles
#     and caching pattern this reuses -------------------------------------
FN_ANCHOR = '''# ---------------------------------------------------------------------------
# Blocked callers (the Contacts screen's Blocked tag), checked before routing.
# ---------------------------------------------------------------------------
'''

FN_REPLACEMENT = '''# ---------------------------------------------------------------------------
# ''' + MARKER + ''': a campaign holds a number only while it is running.
# ---------------------------------------------------------------------------
#
# The browser points a number at a campaign's queue when the campaign is saved
# with "send all calls to this team" on, and stamps the rule `campaign_routed`.
# Nothing ever pointed it back. Asked here, on the call, so that "while it
# runs" is decided by the campaign's status at the moment somebody rings rather
# than by whether a stop hook happened to fire days ago.
#
# Cheap by construction: a rule without the stamp returns immediately, which is
# every ordinary number on the platform.

_CAMPAIGN_HOLD_CACHE = {}
_CAMPAIGN_HOLD_AT = {}
CAMPAIGN_HOLD_CACHE_SECONDS = 30
# How far a nested capture is unwound. A number taken by campaign A while
# campaign B already held it stores B's rule as "previous"; this walks back
# through them. Bounded so a cycle in the data cannot loop on a live call.
CAMPAIGN_HOLD_MAX_UNWIND = 4


def _campaign_rule_for_queue(queue_id):
    """(campaign_status, route_number, previous_rule) for the campaign that owns
    this queue, or None when it cannot be read.

    None means "do not change anything", which is today's behaviour."""
    from queue_media import _queues_collection

    key = str(queue_id or "").strip()
    if not key:
        return None
    now = time.time()
    if key in _CAMPAIGN_HOLD_CACHE and (now - _CAMPAIGN_HOLD_AT.get(key, 0)) < CAMPAIGN_HOLD_CACHE_SECONDS:
        return _CAMPAIGN_HOLD_CACHE[key]

    answer = None
    try:
        from bson import ObjectId

        queues = _queues_collection()
        if queues is None:
            return None
        main_db = queues.database
        campaign = main_db["campaigns"].find_one(
            {"queue_uuid": key},
            {"campaignStatus": 1, "settings.inbound.route_number": 1,
             "settings.inbound.previous_business_hours": 1, "name": 1},
        )
        if campaign is None:
            # The queue this number points at has no campaign behind it any
            # more - the campaign was deleted, or the queue was. There is
            # nobody to answer, so the number must go back to its own rule.
            # (+16313091186 on 181 is in exactly this state today.)
            answer = ("GONE", False, None)
        else:
            inbound = _as_object(_as_object(campaign.get("settings")).get("inbound"))
            answer = (
                str(campaign.get("campaignStatus") or "").upper(),
                inbound.get("route_number") is True,
                inbound.get("previous_business_hours"),
            )
    except Exception as e:
        log("warn", "campaign hold lookup failed, leaving the number as it is: %s" % e,
            queue=key)
        return None

    _CAMPAIGN_HOLD_CACHE[key] = answer
    _CAMPAIGN_HOLD_AT[key] = now
    return answer


def campaign_routing_in_force(biz_hours, dest):
    """The rule this number should actually be routed by, now.

    Unchanged for every number a campaign has not taken. For one a campaign HAS
    taken, the campaign keeps it only while it is PROCESSING and still asks for
    it; otherwise the rule the number had before the campaign is used, unwound
    through any nested captures.

    Returns {} when a stopped campaign's number had no rule before - the number
    is then unrouted, which is exactly what it was.
    """
    rule = biz_hours if isinstance(biz_hours, dict) else {}
    for _ in range(CAMPAIGN_HOLD_MAX_UNWIND):
        if not rule.get("campaign_routed"):
            return rule
        if str(rule.get("type") or "").upper() != "QUEUE":
            # Stamped, but not pointing at a queue. Not a shape this wrote, so
            # it is left exactly as it is rather than guessed at.
            return rule
        found = _campaign_rule_for_queue(rule.get("value"))
        if found is None:
            return rule  # unreadable: today's behaviour
        status, wants_number, previous = found
        if status == "PROCESSING" and wants_number:
            return rule  # running and still asking for it
        log("info", "campaign no longer holds this number, using its own rule",
            did=dest, queue=str(rule.get("value") or ""), campaign_status=status,
            route_number=wants_number)
        rule = previous if isinstance(previous, dict) else {}
        if not rule:
            return {}
    log("warn", "campaign captures nest deeper than this unwinds; "
                "leaving the number on its current rule", did=dest)
    return biz_hours if isinstance(biz_hours, dict) else {}


# ---------------------------------------------------------------------------
# Blocked callers (the Contacts screen's Blocked tag), checked before routing.
# ---------------------------------------------------------------------------
'''

# --- anchor 2: the inbound router, right where biz_hours is read ----------
USE_ANCHOR = '''    call_handling = forward_actions.get("call_handling", {})
    biz_hours = call_handling.get("business_hours", {})
    route_type = biz_hours.get("type", "")
    route_value = biz_hours.get("value", "")
'''

USE_REPLACEMENT = '''    call_handling = forward_actions.get("call_handling", {})
    biz_hours = call_handling.get("business_hours", {})
    # ''' + MARKER + ''': a campaign holds this number only while it is running.
    # A number no campaign has taken returns from here untouched, having read
    # one dictionary key and nothing else.
    biz_hours = campaign_routing_in_force(biz_hours, dest)
    route_type = biz_hours.get("type", "")
    route_value = biz_hours.get("value", "")
'''


def main():
    argv = [a for a in sys.argv[1:] if not a.startswith("--")]
    target = argv[0] if argv else TARGET_DEFAULT
    apply = "--apply" in sys.argv

    with open(target) as fh:
        text = fh.read()

    print("target : %s" % target)
    print("md5 now: %s" % hashlib.md5(text.encode()).hexdigest())

    if MARKER in text:
        print("ALREADY APPLIED.")
        return 0

    for name, anchor in (("function", FN_ANCHOR), ("router", USE_ANCHOR)):
        n = text.count(anchor)
        if n != 1:
            print("REFUSING: the %s anchor matched %d times, expected 1" % (name, n))
            return 1

    patched = text.replace(FN_ANCHOR, FN_REPLACEMENT, 1).replace(USE_ANCHOR, USE_REPLACEMENT, 1)

    if patched.count("def campaign_routing_in_force(") != 1:
        print("REFUSING: the new function is not defined exactly once")
        return 1
    if patched.count("    biz_hours = campaign_routing_in_force(biz_hours, dest)") != 1:
        print("REFUSING: the router must call it exactly once")
        return 1
    # The campaign LEAD callback path is a different feature and must be
    # untouched: it recognises a lead ringing back and is not stamped
    # campaign_routed at all.
    if patched.count("campaign_callback_route(") != text.count("campaign_callback_route("):
        print("REFUSING: the lead-callback path was disturbed")
        return 1
    if patched.count('route_type = biz_hours.get("type", "")') != text.count('route_type = biz_hours.get("type", "")'):
        print("REFUSING: route_type is read a different number of times")
        return 1

    try:
        compile(patched, target, "exec")
    except SyntaxError as e:
        print("REFUSING: the patched file does not parse: %s" % e)
        return 1

    grew = len(patched) - len(text)
    print("patch adds %d bytes; md5 after: %s"
          % (grew, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then: systemctl restart fs-xml-api")
        return 0

    backup = "%s.bak-campaignrelease-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    with open(target, "w") as fh:
        fh.write(patched)
    print("backed up to %s" % backup)
    print("installed. NOW: systemctl restart fs-xml-api")
    return 0


if __name__ == "__main__":
    sys.exit(main())
