#!/usr/bin/env python3
"""MCM_CAMPAIGN_DELIVERY_V1 - queue-agent-service (port 9006) part.

    python3 patch_queue_service.py <queue_agent_service.py> --check    # say what would change
    python3 patch_queue_service.py <queue_agent_service.py> --apply    # write it
    python3 patch_queue_service.py <queue_agent_service.py> --revert   # take exactly these edits out

Three edits, all anchored on original code (each anchor must occur exactly
once or nothing is written):

  A. before plan_for(): campaign_flat_tiers() and deliverable_view()
  B. inside plan_for(): a CAMPAIGN queue's tiers are flattened before
     decide_ring(), so every member is in the first ring
  C. in the request router: GET /api/callcenter/queues/<queue>/deliverable
     (read only: who this queue would ring right now, and why not the rest)

Why A/B (14 Oct 2026, campaign 6acf81c965cc48dbac6f0a79, queue
6acf81c965cc48dbac6f0a63): campaign-api writes each member's tier as
level = their index in the member list (CampaignRepository: `level: index`).
Nobody chooses it - the campaign form has no tier. decide_ring() widens one
level per ACD_STEP_SECONDS (15 s), so member 2 (ext 1000, level 1) was only
offered after the lead had waited 15 s: the log said "Round 1 of 2: Ringing
1 together: 8706" and then "Nobody can take it right now - 1 on a call" for a
lead the dialer had dialled and held for 1000.

After --apply the file is compiled (py_compile) to prove it parses.
--revert replaces each inserted text with its original anchor.
"""
import py_compile
import sys
import tempfile
import os
import shutil

MARK = "MCM_CAMPAIGN_DELIVERY_V1"

ANCHOR_A = "def plan_for(queue, rows, tiers, strategy, waited, tried, now, caller_skills=()):\n"

INSERT_A = '''# MCM_CAMPAIGN_DELIVERY_V1 (14 Oct 2026): a campaign's queue rings as one ring.
# campaign-api writes each campaign member's tier with level = their place in
# the member list (0, 1, 2 ...). Nobody chooses that - the campaign form has
# no tier - but with widening on, member 2 was only offered after the customer
# had waited ACD_STEP_SECONDS, member 3 after twice that, while the dialer had
# dialled the lead FOR member 2. On a CAMPAIGN queue every level is the first;
# the old level still orders people (position), so a one-at-a-time strategy
# keeps the member order. Every other queue is untouched.
CAMPAIGN_QUEUE_TYPES = ("CAMPAIGN",)


def campaign_flat_tiers(queue, tiers):
    if not isinstance(queue, dict) or not tiers:
        return tiers
    if str(queue.get("type") or "").strip().upper() not in CAMPAIGN_QUEUE_TYPES:
        return tiers
    flat = {}
    for name, tier in tiers.items():
        tier = dict(tier or {})
        tier["position"] = _as_int(tier.get("level")) * 100000 + _as_int(tier.get("position"))
        tier["level"] = 0
        flat[name] = tier
    return flat


def deliverable_view(queue_key, now=None):
    """Who this queue would ring for a caller arriving right now, and why not
    the others. The dialer (campaign-api) asks this before it dials a lead for
    somebody, so it can never dial for a person the queue will not ring: one
    rule, read from one place. Read only - nothing is remembered or written."""
    started = time.time() if now is None else float(now)
    now_i = int(started)
    rows, tiers, queue = cached_queue_agents(queue_key, load_queue_roster, started)
    if not queue:
        return {"queue": queue_key, "found": False, "mark": "MCM_CAMPAIGN_DELIVERY_V1",
                "at": now_i, "agents": []}
    plan = plan_for(queue, rows, tiers, queue_ring_strategy(queue), 0.0, (), now_i)
    offered = {str(r.get("name") or "").strip() for r in (plan.get("agents") or [])}
    for_queue = queue_identifiers(str(queue.get("_id") or queue_key), queue)
    wrap_default = queue_wrap_seconds(queue)
    agents = []
    for row in rows or ():
        name = str(row.get("name") or "").strip()
        if not name:
            continue
        state = duty_state(row, now_i, wrap_default, for_queue)
        ok = name in offered
        why = ""
        if not ok:
            if row.get("suspended_member"):
                why = "suspended"
            elif not str(row.get("contact") or "").strip():
                why = "no-contact"
            elif missed_too_many(row, now_i):
                why = "missed-calls"
            elif state != AVAILABLE:
                why = state
            else:
                why = "not-in-first-ring"
        agents.append({"name": name, "deliverable": ok, "state": state, "why": why})
    return {"queue": queue_key, "found": True, "mark": "MCM_CAMPAIGN_DELIVERY_V1",
            "at": now_i, "agents": agents}


'''

ANCHOR_B = (
    '    for_queue = queue_identifiers(str((queue or {}).get("_id") or ""), queue)\n'
    '    return decide_ring(\n'
)
NEW_B = (
    '    for_queue = queue_identifiers(str((queue or {}).get("_id") or ""), queue)\n'
    '    tiers = campaign_flat_tiers(queue, tiers)  # MCM_CAMPAIGN_DELIVERY_V1\n'
    '    return decide_ring(\n'
)

ANCHOR_C = "            match = re.match(r'^/api/callcenter/queues/(.+)/callbacks$', path)\n"
INSERT_C = (
    "            # MCM_CAMPAIGN_DELIVERY_V1: who this queue would ring right now (read only).\n"
    "            match = re.match(r'^/api/callcenter/queues/(.+)/deliverable$', path)\n"
    "            if match and method == \"GET\":\n"
    "                self._send(deliverable_view(unquote(match.group(1))))\n"
    "                return\n"
    "\n"
)


def edits():
    return [
        ("A (helpers before plan_for)", ANCHOR_A, INSERT_A + ANCHOR_A),
        ("B (flatten a campaign queue's tiers in plan_for)", ANCHOR_B, NEW_B),
        ("C (GET .../deliverable)", ANCHOR_C, INSERT_C + ANCHOR_C),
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
