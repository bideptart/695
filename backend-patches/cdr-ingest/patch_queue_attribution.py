#!/usr/bin/env python3
"""Record which queue a call came through, and how long the caller waited.

callcenter-queue.lua already stamps the queue's identity and timings onto the
caller's channel (cc_queue_call / cc_queue_id / cc_queue_name /
cc_queue_joined_epoch / cc_queue_answered_epoch / cc_agent / cc_agent_bridged),
and mod_xml_cdr already writes every one of them into the CDR file. Nothing
read them. So call_history had no queue on any row - 22 of 8,533 rows
platform-wide carried forward_type='QUEUE', and none of those came from here -
and waitsec was blank on all 873 calls of the last seven days. Every per-queue
number a report could show (offered, handled, abandoned, service level, average
speed of answer) had nothing to group by and no wait to measure.

Two corrections come with it:

  * The queue answers the caller immediately to play hold music. answer_stamp
    therefore marks the start of the WAIT, not of a conversation, so a caller
    who gave up after 47 seconds on hold was filed as answered and not missed.
    What decides it is whether an agent ever came on the line.

  * Time on hold is inside billsec for the same reason. waitsec now carries it
    separately, so talk time is billsec - waitsec.

Idempotent: re-running is a no-op. Every edit asserts its anchor first, so a
changed file fails loudly instead of being silently half-patched.
"""
import datetime
import os
import shutil
import sys

TARGET = "/opt/cdr-ingest.py"

HELPERS = '''def _epoch(v):
    """A CDR epoch is text, absent, or the literal "0" for "never happened"."""
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return 0


def queue_fields(g):
    """Which queue this call came through, and how long the caller waited.

    callcenter-queue.lua stamps the queue's identity on the caller's channel
    when the call joins, and the agent's identity when one picks up;
    mod_xml_cdr writes them into this file. Returns {} for an ordinary call,
    so nothing outside a queue call changes."""
    if str(g("cc_queue_call") or "").lower() != "true":
        return {}

    queue_uuid = g("cc_queue_id") or g("sip_h_X-Queue")
    if not queue_uuid or queue_uuid == "unknown":
        return {}

    bridged = str(g("cc_agent_bridged") or "").lower() == "true"

    # cc_agent usually holds the agent's extension, but the queue sometimes
    # puts their display name there instead - and a name in the extension
    # column would be counted as an agent nobody can look up.
    agent = (g("cc_agent") or "").replace("_web", "").strip()
    if not agent.isdigit():
        agent = None

    # The queue answers straight away to start the hold music, so the caller's
    # wait runs from the moment the call joined the queue up to an agent
    # picking up - or, when nobody ever did, up to the caller hanging up.
    joined = _epoch(g("cc_queue_joined_epoch")) or _epoch(g("answer_epoch")) \\
        or _epoch(g("start_epoch"))
    ended = _epoch(g("end_epoch"))

    if bridged:
        # cc_bridge_answer_epoch is stamped on this channel the moment the
        # agent picks up. cc_queue_answered_epoch is not usable in its place:
        # the queue script writes it only after the bridge returns - by which
        # time the call is over - so it reads as the hang-up time and would
        # report the entire call as time spent waiting. On all 53 answered
        # queue calls in the CDR archive it equals end_epoch exactly. Believe
        # it only when it plainly is not the end of the call, and otherwise
        # leave the wait blank: a missing measurement must not become a wrong
        # one.
        reached = _epoch(g("cc_bridge_answer_epoch"))
        if not reached:
            late = _epoch(g("cc_queue_answered_epoch"))
            reached = late if late and late != ended else 0
        waited = reached - joined if (joined and reached >= joined) else None
    else:
        waited = ended - joined if (joined and ended >= joined) else None

    # The lua falls back to the queue's own id when a queue has no name; a
    # 24-character hex string is not a name, so leave it blank and let the
    # screen look the real one up rather than print an id at people.
    name = g("cc_queue_name")
    if name in (None, "", "unknown", queue_uuid):
        name = None

    return {
        "forward_type": "QUEUE",
        "forward_value": cut(queue_uuid, 40),
        "forward_name": cut(name, 25),
        "waitsec": str(waited) if waited is not None else None,
        # Hold music sets answer_stamp, so the usual "answered means not
        # missed" rule filed every abandoned queue call as handled. An agent
        # coming on the line is what actually decides it.
        "is_missed": 0 if bridged else 1,
        # extension means "which of our people was on this call". On the
        # caller's leg it was being filled with the caller's own number, so an
        # abandoned queue call counted an outside caller as one of the agents.
        # Only an agent who actually picked up belongs here.
        "extension": cut(agent, 16),
    }


'''

EDITS = [
    # 1. the helpers, immediately above the parser that uses them
    ("def parse(path):", HELPERS + "def parse(path):"),

    # 2. queue attribution on every parsed leg (last wins, so a queue call's
    #    is_missed / extension override the general rule above)
    ('                            or g("call_uuid"), 36),\n    }',
     '                            or g("call_uuid"), 36),\n'
     '        # The insert reads every column in COLS by name, so the queue columns\n'
     '        # must exist on every row - blank for an ordinary call.\n'
     '        "forward_type": None,\n'
     '        "forward_value": None,\n'
     '        "forward_name": None,\n'
     '        "waitsec": None,\n'
     '        # Last, so a queue call\'s own verdict on missed/agent wins over\n'
     '        # the general rules above.\n'
     '        **queue_fields(g),\n    }'),

    # 3. write the new columns on a solo insert
    ('"status", "bridge_uuid", "display_caller_number", "contact_name", "b_leg_uuid"]',
     '"status", "bridge_uuid", "display_caller_number", "contact_name", "b_leg_uuid",\n'
     '        "forward_type", "forward_value", "forward_name", "waitsec"]'),

    # 4. and keep them when the two legs are merged
    ('              "billsec", "hangup_cause", "status", "is_missed"]',
     '              "billsec", "hangup_cause", "status", "is_missed",\n'
     '              "forward_type", "forward_value", "forward_name", "waitsec"]'),

    # 5. merge_fields: take the attribution from whichever leg entered the queue
    ('    status = "COMPLETED" if answered else (hangup_cause or "NO_ANSWER")\n'
     '    duration = max(carrier["duration"] or 0, user["duration"] or 0)',
     '    status = "COMPLETED" if answered else (hangup_cause or "NO_ANSWER")\n'
     '    duration = max(carrier["duration"] or 0, user["duration"] or 0)\n'
     '\n'
     '    # The queue is stamped on whichever leg entered it - the carrier\'s leg\n'
     '    # for a call from outside. Carrying it through is what stops the merge\n'
     '    # from nulling out the attribution the insert just wrote.\n'
     '    queued = carrier if carrier.get("forward_type") else user\n'
     '    is_missed = 0 if answered else 1\n'
     '    if queued.get("forward_type") == "QUEUE":\n'
     '        is_missed = queued.get("is_missed", is_missed)'),

    ('        "status": cut(status, 30),\n'
     '        "is_missed": 0 if answered else 1,\n'
     '    }\n'
     '\n'
     '\n'
     'EXTENSION_RE',
     '        "status": cut(status, 30),\n'
     '        "is_missed": is_missed,\n'
     '        "forward_type": queued.get("forward_type"),\n'
     '        "forward_value": queued.get("forward_value"),\n'
     '        "forward_name": queued.get("forward_name"),\n'
     '        "waitsec": queued.get("waitsec"),\n'
     '    }\n'
     '\n'
     '\n'
     'EXTENSION_RE'),

    # 6. same for an extension-to-extension call that went through a queue
    ('        "status": cut("COMPLETED" if answered else (hangup_cause or "NO_ANSWER"), 30),\n'
     '        "is_missed": 0 if answered else 1,\n'
     '    }',
     '        "status": cut("COMPLETED" if answered else (hangup_cause or "NO_ANSWER"), 30),\n'
     '        "is_missed": (queued.get("is_missed", 0 if answered else 1)\n'
     '                      if queued.get("forward_type") == "QUEUE"\n'
     '                      else (0 if answered else 1)),\n'
     '        "forward_type": queued.get("forward_type"),\n'
     '        "forward_value": queued.get("forward_value"),\n'
     '        "forward_name": queued.get("forward_name"),\n'
     '        "waitsec": queued.get("waitsec"),\n'
     '    }'),

    ('    caller = strip_web(a["caller_id_number"])\n'
     '    callee = a["destination_number"] or strip_web(b["caller_id_number"])',
     '    caller = strip_web(a["caller_id_number"])\n'
     '    callee = a["destination_number"] or strip_web(b["caller_id_number"])\n'
     '    # As in merge_fields: whichever leg entered the queue carries the\n'
     '    # attribution, and the merge has to preserve it.\n'
     '    queued = a if a.get("forward_type") else b'),
]


def main():
    apply_ = "--apply" in sys.argv
    src = open(TARGET, encoding="utf-8").read()

    if "def queue_fields(" in src:
        print("already patched - nothing to do")
        return 0

    out = src
    for i, (anchor, replacement) in enumerate(EDITS, 1):
        n = out.count(anchor)
        if n != 1:
            print("FAILED edit %d: anchor found %d times, expected exactly 1" % (i, n))
            print("  anchor: %r" % anchor[:90])
            return 1
        out = out.replace(anchor, replacement, 1)
        print("  edit %d ok" % i)

    compile(out, TARGET, "exec")
    print("compiles cleanly")

    if not apply_:
        print("DRY RUN - pass --apply to write")
        return 0

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = "/root/unified_copy_backup/cdr-ingest.py.%s.bak" % stamp
    os.makedirs("/root/unified_copy_backup", exist_ok=True)
    shutil.copy2(TARGET, backup)
    open(TARGET, "w", encoding="utf-8").write(out)
    print("backup : %s" % backup)
    print("written: %s" % TARGET)
    return 0


if __name__ == "__main__":
    sys.exit(main())
