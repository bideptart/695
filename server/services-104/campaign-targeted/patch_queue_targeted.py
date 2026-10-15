#!/usr/bin/env python3
"""MCM_CAMPAIGN_TARGETED_V1 - queue-agent-service (port 9006) part.

    python3 patch_queue_targeted.py <queue_agent_service.py> --check    # say what would change
    python3 patch_queue_targeted.py <queue_agent_service.py> --apply    # write it
    python3 patch_queue_targeted.py <queue_agent_service.py> --revert   # take exactly these edits out

What went wrong (15 Oct 2026 07:20, tenant 1788355756574, campaign "Test
Progressive Campaign 3" 6ad0614a7e1b8fc902162b69, queue
6ad0614a7e1b8fc902162b56, agents 8706 and 1000):

  campaign-api held 8706 for lead ...b78 (sip 6bd50aae...) and 1000 for lead
  ...b79 (sip 31569b45...): one lead per agent, correctly. When ...b78
  answered, the switch asked this service who to ring and was told
  "Ringing 2 together: 8706, 1000" (strategy ring-all; MCM_CAMPAIGN_DELIVERY_V1
  puts every campaign member in the first ring). FreeSWITCH rang three
  browser legs, both agents' browsers auto-answered, 1000's 200 OK won at
  07:20:48 and 8706's legs were cancelled with LOSE_RACE. 8706's screen
  showed a wrap-up for a call it never had; 1000 got the lead dialled for
  8706. The lead dialled for 1000 (...b79, call 9f234250...) then heard hold
  music for 34 s ("Nobody can take it right now - 2 on a call") and went to
  8706.

The hold the dialer writes (agent_reservations: _id = the agent's queue
login, call_id = the sip id it chose) and the lead's own leg (exported by
esl-manager CampaignController.buildExports as sip_h_X-cid = that same sip
id) already name each other. This patch joins them:

  - on the first poll for a caller in a CAMPAIGN queue the service reads the
    leg's sip_h_X-cid (and, when no hold is found, X-CampaignType /
    X-CampaignUuid) over the event socket, once, and finds the hold with
    call_id = X-cid. The agent it names is this lead's TARGET, remembered
    with the caller (so a lapsed or released hold changes nothing);
  - a campaign caller is offered to ONE agent at a time, never ring-all:
      1. the target, when the queue would ring them now (and they have not
         just been rung for this caller);
      2. the target is briefly busy (on a call, being rung, wrapping up) and
         the caller has waited less than CAMPAIGN_TARGET_GRACE_SECONDS
         (default 6): nobody yet, the switch asks again;
      3. otherwise the next free agent of this queue who has joined the
         campaign (campaign_event_logs, the dialer's own roster) and has no
         lead of their own in flight (no live hold for another call, not
         the target of another waiting campaign caller) - one person;
      4. nobody: the switch keeps the caller on hold and asks again.
    A caller with no dialer behind it (a customer ringing an Inbound
    campaign) skips 1-2 and the roster rule, but still rings one at a time
    and never somebody with a lead in flight.
  - a waiting campaign caller "claims" (priority check) only the one agent
    it would ring, not every member.

Three edits, all anchored on original code (each anchor must occur exactly
once or nothing is written). Works with or without MCM_CAMPAIGN_DELIVERY_V1:
  A. helpers, inserted before EMPTY_ANSWER
  B. _queue_agents: the campaign decision right after plan_for()
  C. claimed_by: a campaign caller claims only the agent it would ring

After --apply the file is compiled (py_compile). --revert replaces each
inserted text with its original anchor.
"""
import os
import py_compile
import shutil
import sys
import tempfile

MARK = "MCM_CAMPAIGN_TARGETED_V1"

ANCHOR_A = 'EMPTY_ANSWER = {"agents": []}\n'

INSERT_A = '''# MCM_CAMPAIGN_TARGETED_V1 (15 Oct 2026): a campaign lead rings only the agent
# the dialer dialled it for. See server/services-104/campaign-targeted/.
TARGETED_QUEUE_TYPES = ("CAMPAIGN",)
SERVER_DIALLED_TYPES = ("PROGRESSIVE", "PREDICTIVE")
# How long a caller waits for their own agent while that agent is only briefly
# busy (a ring, a call ending, a wrap-up) before somebody else is offered.
CAMPAIGN_TARGET_GRACE_SECONDS = float(os.environ.get("CAMPAIGN_TARGET_GRACE_SECONDS", "6") or 6)
CAMPAIGN_LINK_ATTEMPTS = 3
CAMPAIGN_ROSTER_SECONDS = 3.0
CAMPAIGN_EVENT_LOGS = "campaign_event_logs"
_UUID_RE = re.compile(r"^[0-9A-Za-z][0-9A-Za-z-]{7,63}$")
_campaign_rosters = {}
_campaign_rosters_lock = threading.Lock()


def is_targeted_queue(queue):
    return isinstance(queue, dict) and str(queue.get("type") or "").strip().upper() in TARGETED_QUEUE_TYPES


def _switch_var(call_uuid, name):
    """(asked, value) for one channel variable of a live call. asked is False
    when the switch could not be asked at all (try again next poll)."""
    if not call_uuid or not _UUID_RE.match(str(call_uuid)):
        return True, ""
    raw = _esl_api("uuid_getvar %s %s" % (call_uuid, name))
    if not raw:
        return False, ""
    value = raw.strip()
    if not value or value == "_undef_" or value.startswith("-ERR"):
        return True, ""
    return True, value


def campaign_call_link(call_uuid, entry, query):
    """Who the dialer dialled this caller for, read once and remembered.

    {"cid": X-cid, "target": queue login or "", "target_name", "campaign",
     "dialler": True when campaign-api placed the call, "done": settled}
    """
    with _calls_lock:
        link = dict(entry.get("mcm_link") or {})
    if link.get("done"):
        return link
    attempts = int(link.get("attempts") or 0) + 1
    asked = True
    cid = str((query.get("cid") or [""])[0] or "").strip() or str(link.get("cid") or "")
    if not cid:
        asked, cid = _switch_var(call_uuid, "sip_h_X-cid")
    hold = None
    if cid:
        try:
            hold = find_one_doc(RESERVATIONS, {"call_id": cid})
        except Exception as e:
            log("warn", "campaign hold could not be read", call_uuid=call_uuid, cid=cid, error=str(e))
            asked = False
    link.update({"cid": cid, "attempts": attempts})
    if hold:
        link.update({
            "target": str(hold.get("_id") or "").strip(),
            "target_name": str(hold.get("agent_name") or "").strip(),
            "target_extension": str(hold.get("extension") or "").strip(),
            "campaign": str(hold.get("campaign_id") or "").strip(),
            "dialler": True,
        })
    else:
        ok_type, kind = _switch_var(call_uuid, "sip_h_X-CampaignType")
        ok_camp, campaign = _switch_var(call_uuid, "sip_h_X-CampaignUuid")
        asked = asked and ok_type and ok_camp
        link.update({
            "target": "", "target_name": "", "target_extension": "",
            "campaign": campaign.strip(),
            "dialler": kind.strip().upper() in SERVER_DIALLED_TYPES,
        })
    # Settled once the switch and the holds could be read (or after a few
    # tries): a leg with no X-cid, or an X-cid with no hold, is a caller the
    # dialer holds nobody for, and that does not change while they wait.
    link["done"] = bool(asked) or attempts >= CAMPAIGN_LINK_ATTEMPTS
    with _calls_lock:
        entry["mcm_link"] = link
    return link


def campaign_roster(campaign_id, now):
    """user_uuids who joined the campaign (Join / auto-join INSERT, Leave
    DELETE - the roster the dialer reads), or None when it cannot be read."""
    campaign_id = str(campaign_id or "").strip()
    if not campaign_id:
        return None
    with _campaign_rosters_lock:
        hit = _campaign_rosters.get(campaign_id)
        if hit and now - hit[0] < CAMPAIGN_ROSTER_SECONDS:
            return hit[1]
    try:
        users = set()
        for doc in find_docs(CAMPAIGN_EVENT_LOGS, {"campaignDetail.campaignId": campaign_id},
                             {"userDetail.user_uuid": 1}):
            for person in doc.get("userDetail") or []:
                if isinstance(person, dict) and str(person.get("user_uuid") or "").strip():
                    users.add(str(person.get("user_uuid")).strip())
    except Exception as e:
        log("warn", "campaign roster could not be read; nobody else is offered this lead",
            campaign=campaign_id, error=str(e))
        return None
    with _campaign_rosters_lock:
        _campaign_rosters[campaign_id] = (now, users)
        if len(_campaign_rosters) > 500:
            _campaign_rosters.clear()
    return users


def _others_targets(entry, now):
    """Agents other waiting campaign callers are being kept for."""
    names = set()
    with _calls_lock:
        for other in _calls.values():
            if other is entry or now - other.get("last_seen", 0) > PRIORITY_ALIVE_SECONDS:
                continue
            target = str((other.get("mcm_link") or {}).get("target") or "")
            if target:
                names.add(target)
    return names


def _who(name, link=None):
    ext = str(name or "").split("@")[0]
    label = str((link or {}).get("target_name") or "").strip()
    return "%s (ext %s)" % (label, ext) if label and label != ext else "ext %s" % ext


def campaign_pick(queue, rows, tiers, entry, waited, tried, now, caller_skills=()):
    """(agents, why): the ONE agent this campaign caller should ring now."""
    link = dict((entry or {}).get("mcm_link") or {})
    target = str(link.get("target") or "")
    cid = str(link.get("cid") or "")
    for_queue = queue_identifiers(str((queue or {}).get("_id") or ""), queue)
    # Everybody the queue could ring right now, whatever tier they sit in: the
    # dialler chose the agent, and a tier must not hide them for a round.
    flat = {name: dict(tier or {}, level=0) for name, tier in (tiers or {}).items()}
    pool = [r for r in (plan_for(queue, rows, flat, RING_ALL, waited, (), now, caller_skills).get("agents") or [])
            if str(r.get("name") or "").strip()]
    tried = set(tried or ())
    if target and target not in tried:
        mine = [r for r in pool if str(r.get("name") or "").strip() == target]
        if mine:
            return mine[:1], "Ringing %s: the dialler dialled this lead for them." % _who(target, link)
        row = next((r for r in rows or () if str(r.get("name") or "").strip() == target), None)
        state = duty_state(row, now, queue_wrap_seconds(queue), for_queue) if row else "gone"
        if state in (ON_A_CALL, OFFERED, WRAPPING_UP) and waited < CAMPAIGN_TARGET_GRACE_SECONDS:
            return [], "Waiting for %s (%s), who this lead was dialled for." % (_who(target, link), state)
    roster = None
    if link.get("dialler"):
        roster = campaign_roster(link.get("campaign"), now)
        if roster is None:
            return [], "Waiting for %s: the campaign's join list could not be read, so nobody else is offered this lead." % (
                _who(target, link) if target else "the agent this lead was dialled for")
    holds = held_agent_names(now)
    kept_for_others = _others_targets(entry, now)
    candidates = []
    for row in pool:
        name = str(row.get("name") or "").strip()
        if name == target or name in tried:
            continue
        hold = holds.get(name)
        if hold and (not cid or str(hold.get("call_id") or "") != cid):
            continue  # a lead of their own is in flight
        if name in kept_for_others:
            continue
        if roster is not None and str((row.get("user_detail") or {}).get("user_uuid") or "").strip() not in roster:
            continue
        candidates.append(row)
    if candidates:
        strategy = normalize_strategy(queue_ring_strategy(queue))
        ordered = order_agents(candidates, "longest-idle-agent" if strategy in ("", RING_ALL) else strategy, tiers or {}, now)
        first = ordered[0]
        if target:
            return [first], "Ringing %s instead: %s cannot take it now." % (
                _who(first.get("name")), _who(target, link))
        return [first], "Ringing %s, one at a time." % _who(first.get("name"))
    if target:
        return [], "Nobody can take it right now: %s is not free and nobody else is." % _who(target, link)
    return [], "Nobody can take it right now: no free agent without a call of their own."


def campaign_targeted(queue, rows, tiers, decision, call_uuid, entry, query, waited, tried, now, caller_skills=()):
    """Replace the queue's decision for a campaign caller with ONE agent."""
    if not is_targeted_queue(queue):
        return
    try:
        link = campaign_call_link(call_uuid, entry, query)
        picked, why = campaign_pick(queue, rows, tiers, entry, waited, tried, now, caller_skills)
    except Exception as e:
        log("warn", "campaign delivery failed; ringing one free agent", call_uuid=call_uuid, error=str(e))
        link = {}
        holds = held_agent_names(now)
        picked = [r for r in (decision.get("agents") or []) if not holds.get(str(r.get("name") or "").strip())][:1]
        why = decision.get("reason") or ""
    decision["agents"] = picked
    decision["rings_together"] = False
    decision["reason"] = why
    if isinstance(decision.get("routing"), dict):
        decision["routing"]["target"] = str(link.get("target") or "")
    log("info", "campaign delivery", queue=str((queue or {}).get("_id") or ""), call_uuid=call_uuid,
        cid=str(link.get("cid") or ""), target=str(link.get("target") or ""),
        dialler=bool(link.get("dialler")), waited=int(waited),
        offered=",".join(str(r.get("name") or "") for r in picked), reason=why, mark="MCM_CAMPAIGN_TARGETED_V1")


'''

ANCHOR_B = (
    '        decision = plan_for(queue, rows, tiers, strategy, waited, tried, now, caller_skills)\n'
    '        chosen = decision["agents"]\n'
)
NEW_B = (
    '        decision = plan_for(queue, rows, tiers, strategy, waited, tried, now, caller_skills)\n'
    '        # MCM_CAMPAIGN_TARGETED_V1: a campaign caller rings ONE agent - the one dialled for it.\n'
    '        campaign_targeted(queue, rows, tiers, decision, call_uuid, entry, query, waited, tried, now, caller_skills)\n'
    '        chosen = decision["agents"]\n'
)

ANCHOR_C = (
    '    plan = plan_for(queue, rows, tiers, strategy, waited, tried, now, entry.get("skills") or ())\n'
    '    agents = plan.get("agents") or []\n'
)
NEW_C = (
    '    # MCM_CAMPAIGN_TARGETED_V1: a campaign caller claims only the one agent it would ring.\n'
    '    if is_targeted_queue(queue):\n'
    '        picked, _ = campaign_pick(queue, rows, tiers, entry, waited, tried, now, entry.get("skills") or ())\n'
    '        return {str(picked[0].get("name") or "")} if picked else set()\n'
    + ANCHOR_C
)


def edits():
    return [
        ("A (helpers before EMPTY_ANSWER)", ANCHOR_A, INSERT_A + ANCHOR_A),
        ("B (the campaign decision in _queue_agents)", ANCHOR_B, NEW_B),
        ("C (claimed_by)", ANCHOR_C, NEW_C),
    ]


def compiles(text):
    d = tempfile.mkdtemp(prefix="mcm-qas-")
    try:
        p = os.path.join(d, "queue_agent_service.py")
        with open(p, "w", encoding="utf-8") as fh:
            fh.write(text)
        py_compile.compile(p, doraise=True)
        return True, ""
    except py_compile.PyCompileError as err:
        return False, str(err)[:400]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    path, mode = sys.argv[1], sys.argv[2]
    text = open(path, encoding="utf-8").read()
    plan = edits()

    if mode == "--revert":
        if MARK not in text:
            print("not patched (%s absent) - nothing to revert" % MARK)
            return 0
        new = text
        for name, anchor, replacement in plan:
            n = new.count(replacement)
            if n != 1:
                print("STOPPING: edit %s found %d times, expected 1 - cannot take it out exactly" % (name, n))
                return 1
            new = new.replace(replacement, anchor, 1)
        if MARK in new:
            print("STOPPING: the marker is still present after taking the edits out")
            return 1
        ok, err = compiles(new)
        if not ok:
            print("STOPPING: the reverted file does not compile: %s" % err)
            return 1
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(new)
        print("reverted %s (3 edits taken out)" % path)
        return 0

    if MARK in text:
        print("already patched (%s present)" % MARK)
        return 0
    for name, anchor, _ in plan:
        n = text.count(anchor)
        if n != 1:
            print("STOPPING: anchor %s found %d times, expected 1 - not the file this patch was written for" % (name, n))
            return 1
    for needed in ("def held_agent_names(", "def _esl_api(", "RESERVATIONS = ", "def plan_for(",
                   "def queue_identifiers(", "PRIORITY_ALIVE_SECONDS", "def order_agents("):
        if needed not in text:
            print("STOPPING: %r is missing - this queue service predates what the patch builds on" % needed)
            return 1
    new = text
    for _, anchor, replacement in plan:
        new = new.replace(anchor, replacement, 1)
    ok, err = compiles(new)
    if not ok:
        print("STOPPING: the patched file does not compile: %s" % err)
        return 1
    if mode == "--check":
        print("would patch %s: 3 edits, compiles" % path)
        return 0
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (3 edits, compiles)" % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
