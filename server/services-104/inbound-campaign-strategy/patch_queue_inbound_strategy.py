#!/usr/bin/env python3
"""MCM_INBOUND_CAMPAIGN_STRATEGY_V1 - queue-agent-service (port 9006).

    python3 patch_queue_inbound_strategy.py <queue_agent_service.py> --check    # say what would change
    python3 patch_queue_inbound_strategy.py <queue_agent_service.py> --apply    # write it
    python3 patch_queue_inbound_strategy.py <queue_agent_service.py> --revert   # take exactly these edits out

What went wrong (21 Oct 2026 07:41:20 UTC, tenant 1788355756574, Inbound
campaign "Test Inbound 2" 6ad5ad43aef992403f3fe574, queue
6ad5ad43aef992403f3fe569, type CAMPAIGN, ring strategy Ring All, agents 8706
and 1000 both on duty):

  A lead (+12135103420) rang the campaign number. The dialplan
  (MCM_INBOUND_CAMPAIGN_V1) tagged the caller's channel a246f24d...
  X-CampaignInbound=1, X-CampaignType=INBOUND, X-CampaignRoute=NUMBER and
  sent it to the queue. callcenter-queue.lua asked
    GET /api/callcenter/queues/6ad5ad43.../agents?strategy=ring-all&call_uuid=a246f24d...
  and was told ONE agent, rings_together=false, "Ringing ext 8706, one at a
  time." (service log: "campaign delivery" ... dialler=false target=""
  mark=MCM_CAMPAIGN_TARGETED_V1).

  Cause: campaign_targeted() (MCM_CAMPAIGN_TARGETED_V1, 15 Oct) replaces the
  queue's decision for EVERY caller of a CAMPAIGN queue with campaign_pick(),
  which returns exactly one agent and forces rings_together=False. That is
  right for a lead the dialler placed for a particular agent; a customer who
  rings IN has nobody dialled for them and should be offered the way the
  queue's own strategy says.

How a ringing-in customer is told apart (nothing new is asked of the switch
for anybody else):
  - campaign_call_link() already reads, once per call, the leg's X-cid and the
    dialler hold behind it. A dialler-placed lead has a hold (target) or is
    PROGRESSIVE / PREDICTIVE (dialler=True): those are never touched here.
  - for the rest, the caller's channel variable sip_h_X-CampaignInbound is read
    once over the event socket (the dialplan sets it to "1" on every call that
    lands in a campaign queue from outside: Inbound and Blended campaigns, the
    NUMBER and LEAD routes, a lead's call back). "1" = rang in. Anything else,
    or a switch that cannot be asked, = today's behaviour (one at a time).

What such a caller now gets:
  - the queue's own decision (plan_for with the strategy the switch sent):
    ring-all -> every free eligible agent at once (rings_together=True);
    any other strategy -> that strategy's order, one at a time, people already
    rung for this caller (tried) passed over - exactly as a QUEUE does;
    skills, ratings, tiers (flat on a campaign queue) as plan_for applies them;
  - narrowed by the campaign rules that still matter:
      * the campaign's JOIN list (campaign_event_logs, the dialler's roster;
        INBOUND_CAMPAIGN_JOIN_LIST=0 in the service's env turns this off and
        leaves the queue's own Available status as the only gate). A join list
        that cannot be read does NOT stop the call: the queue's own Available
        status decides (a customer is on the line and nobody was dialled for
        them), and the log says so;
      * nobody with a dialler lead of their own in flight (a live hold);
      * nobody another waiting campaign caller is being kept for.
  - claimed_by() (the priority check) claims for such a caller whom it would
    ring: everybody on ring-all, the first one otherwise.

Dialler-placed leads, an unknown queue, and every non-CAMPAIGN queue are
unchanged byte for byte in behaviour.

Three edits, each anchored on MCM_CAMPAIGN_TARGETED_V1 code (each anchor must
occur exactly once or nothing is written):
  A. helpers, inserted before def campaign_targeted(
  B. campaign_targeted: the ringing-in branch right after campaign_call_link()
  C. claimed_by: a ringing-in caller claims whom the strategy would ring

After --apply the file is compiled (py_compile). --revert replaces each
inserted text with its original anchor.
"""
import os
import py_compile
import shutil
import sys
import tempfile

MARK = "MCM_INBOUND_CAMPAIGN_STRATEGY_V1"
NEEDS = "MCM_CAMPAIGN_TARGETED_V1"

ANCHOR_A = "def campaign_targeted(queue, rows, tiers, decision, call_uuid, entry, query, waited, tried, now, caller_skills=()):\n"

INSERT_A = '''# MCM_INBOUND_CAMPAIGN_STRATEGY_V1 (21 Oct 2026): a customer who rings IN to a
# campaign (X-CampaignInbound: 1 on their channel, no dialler hold behind them)
# is offered the way the queue's own ring strategy says - ring-all rings every
# free agent who joined the campaign at once - instead of one at a time.
# Leads the dialler placed keep MCM_CAMPAIGN_TARGETED_V1 unchanged.
# See server/services-104/inbound-campaign-strategy/.
INBOUND_CAMPAIGN_JOIN_LIST = str(os.environ.get("INBOUND_CAMPAIGN_JOIN_LIST", "1") or "1").strip().lower() not in (
    "0", "false", "no", "off")


def inbound_campaign_caller(call_uuid, entry, link):
    """True for a customer who rang in to a campaign. The caller's channel
    variable sip_h_X-CampaignInbound is read once and remembered with the
    call; a dialler-placed lead is never one."""
    link = link or {}
    if link.get("dialler") or str(link.get("target") or "").strip():
        return False
    with _calls_lock:
        known = dict(entry.get("mcm_link") or {})
    if known.get("inbound_done"):
        return bool(known.get("inbound"))
    asked, flag = _switch_var(call_uuid, "sip_h_X-CampaignInbound")
    inbound = str(flag or "").strip() == "1"
    attempts = int(known.get("inbound_attempts") or 0) + 1
    with _calls_lock:
        stored = entry.get("mcm_link")
        if not isinstance(stored, dict):
            stored = {}
            entry["mcm_link"] = stored
        stored.update({"inbound": inbound, "inbound_attempts": attempts,
                       "inbound_done": bool(asked) or attempts >= CAMPAIGN_LINK_ATTEMPTS})
    return inbound


def inbound_campaign_known(entry):
    """What inbound_campaign_caller() settled for this caller, without asking
    the switch (the priority check runs for OTHER callers)."""
    link = (entry or {}).get("mcm_link") or {}
    return bool(link.get("inbound")) and not link.get("dialler") and not str(link.get("target") or "").strip()


def inbound_campaign_keep(agents, entry, link, now):
    """(kept, left_out): of the people the queue would ring, those a customer
    ringing in to the campaign may be offered. left_out is a short note."""
    roster = None
    campaign = str((link or {}).get("campaign") or "").strip()
    if INBOUND_CAMPAIGN_JOIN_LIST and campaign:
        roster = campaign_roster(campaign, now)
        if roster is None:
            log("warn", "inbound campaign: join list unreadable; the queue's own Available status decides",
                campaign=campaign, mark="MCM_INBOUND_CAMPAIGN_STRATEGY_V1")
    holds = held_agent_names(now)
    kept_for_others = _others_targets(entry, now)
    kept = []
    dropped = {}
    for row in agents or ():
        name = str(row.get("name") or "").strip()
        if not name:
            continue
        if holds.get(name):
            why = "a lead of their own in flight"
        elif name in kept_for_others:
            why = "kept for a dialled lead"
        elif roster is not None and str((row.get("user_detail") or {}).get("user_uuid") or "").strip() not in roster:
            why = "not joined the campaign"
        else:
            kept.append(row)
            continue
        dropped.setdefault(why, []).append(name.split("@")[0])
    note = "; ".join("%s: %s" % (why, ", ".join(names)) for why, names in dropped.items())
    return kept, note


def inbound_campaign_decide(queue, decision, call_uuid, entry, link, waited, now):
    """Keep the queue's own decision (its strategy) for a customer who rang
    in, narrowed by the campaign rules that still matter."""
    kept, note = inbound_campaign_keep(decision.get("agents") or [], entry, link, now)
    together = bool(decision.get("rings_together"))
    reason = str(decision.get("reason") or "")
    if kept and note:
        if together:
            reason = "Ringing %d together: %s (left out - %s)." % (
                len(kept), ", ".join(_who(r.get("name")) for r in kept), note)
        else:
            reason = "Ringing %s, one at a time (left out - %s)." % (_who(kept[0].get("name")), note)
    elif not kept and note:
        reason = "Nobody can take it right now: %s." % note
    decision["agents"] = kept
    decision["rings_together"] = together
    decision["reason"] = reason
    if isinstance(decision.get("routing"), dict):
        decision["routing"]["target"] = ""
        decision["routing"]["inbound_campaign"] = True
    log("info", "campaign delivery", queue=str((queue or {}).get("_id") or ""), call_uuid=call_uuid,
        cid=str((link or {}).get("cid") or ""), target="", dialler=False, inbound=True,
        campaign=str((link or {}).get("campaign") or ""), rings_together=together, waited=int(waited),
        offered=",".join(str(r.get("name") or "") for r in kept), reason=reason,
        mark="MCM_INBOUND_CAMPAIGN_STRATEGY_V1")


'''

ANCHOR_B = (
    "        link = campaign_call_link(call_uuid, entry, query)\n"
    "        picked, why = campaign_pick(queue, rows, tiers, entry, waited, tried, now, caller_skills)\n"
)
NEW_B = (
    "        link = campaign_call_link(call_uuid, entry, query)\n"
    "        # MCM_INBOUND_CAMPAIGN_STRATEGY_V1: a customer who rang in follows the queue's ring strategy.\n"
    "        if inbound_campaign_caller(call_uuid, entry, link):\n"
    "            inbound_campaign_decide(queue, decision, call_uuid, entry, link, waited, now)\n"
    "            return\n"
    "        picked, why = campaign_pick(queue, rows, tiers, entry, waited, tried, now, caller_skills)\n"
)

ANCHOR_C = (
    "    if is_targeted_queue(queue):\n"
    "        picked, _ = campaign_pick(queue, rows, tiers, entry, waited, tried, now, entry.get(\"skills\") or ())\n"
)
NEW_C = (
    "    # MCM_INBOUND_CAMPAIGN_STRATEGY_V1: a customer who rang in claims whom the queue's strategy would ring.\n"
    "    if is_targeted_queue(queue) and inbound_campaign_known(entry):\n"
    "        plan = plan_for(queue, rows, tiers, strategy, waited, tried, now, entry.get(\"skills\") or ())\n"
    "        kept, _ = inbound_campaign_keep(plan.get(\"agents\") or [], entry, entry.get(\"mcm_link\") or {}, now)\n"
    "        if not kept:\n"
    "            return set()\n"
    "        if plan.get(\"rings_together\"):\n"
    "            return {str(r.get(\"name\") or \"\") for r in kept}\n"
    "        return {str(kept[0].get(\"name\") or \"\")}\n"
    + ANCHOR_C
)


def edits():
    return [
        ("A (helpers before campaign_targeted)", ANCHOR_A, INSERT_A + ANCHOR_A),
        ("B (the ringing-in branch in campaign_targeted)", ANCHOR_B, NEW_B),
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
    if NEEDS not in text:
        print("STOPPING: %s is not on this file - install apply-campaign-targeted.sh first" % NEEDS)
        return 1
    for name, anchor, _ in plan:
        n = text.count(anchor)
        if n != 1:
            print("STOPPING: anchor %s found %d times, expected 1 - not the file this patch was written for" % (name, n))
            return 1
    for needed in ("def _switch_var(", "def campaign_roster(", "def _others_targets(", "def _who(",
                   "def held_agent_names(", "CAMPAIGN_LINK_ATTEMPTS = ", "def plan_for(", "_calls_lock"):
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
