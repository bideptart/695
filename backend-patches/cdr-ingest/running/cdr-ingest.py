#!/usr/bin/env python3
"""Load FreeSWITCH CDR files into each tenant's call_history table.

FreeSWITCH writes one .cdr.xml per call LEG to /opt/call-recordings/cdr — a
bridged call is always two files (an internal/user-facing leg and a leg that
actually touches the phone network), cross-referencing each other's uuid via
<bridge_uuid>. Left unmerged, one real call showed up as two separate rows,
each carrying only half the truth: the carrier leg has the real external
number but a garbled "other side" (routing-prefixed for outbound, a WebRTC
session token for inbound); the user leg has the real agent name and a clean
number but a garbled "other side" the other way. This merges the pair into one
row using whichever leg actually knows each fact.

Design notes:
  * Routing is by company_uuid from the CDR, resolved against companies.db_name.
    The domain (sip_h_X-Domain / sip_from_host) is only a fallback, because some
    legs carry an IP host rather than a tenant domain.
  * Leg role (carrier vs user) is decided by whether either SIP host on the leg
    is a known carrier IP — NOT by the "a_" filename prefix, which flips which
    leg it labels depending on call direction (confirmed on real inbound vs
    outbound pairs). If both legs (or neither) look like the carrier, the pair
    is ambiguous and is left as two separate rows rather than guessed at.
  * Legs are correlated by <bridge_uuid> when present, falling back to
    <signal_bond> when it is not. bridge_uuid is only set once a call actually
    bridges (media connects) — a missed, cancelled, or failed call never gets
    one on either leg, so it could never be matched to its sibling and showed
    up as two permanently-separate rows (one of them showing a WebRTC session
    token like "s2bshi0f" as if it were a real number). signal_bond is set at
    call-SETUP time regardless of outcome, and is confirmed (on real declined
    and cancelled pairs) to point from one leg to the other's uuid the same
    way bridge_uuid does. bridge_uuid always wins when both are present, so
    every already-working bridged-call merge is completely unaffected by this
    - only calls that never bridged newly become matchable.
  * A leg with a correlation uuid whose partner hasn't arrived yet is inserted
    solo (with b_leg_uuid pointing at the expected partner) so the call is
    never invisible while waiting; when the partner file does arrive, it
    merges its facts into that same row instead of inserting a second one.
    b_leg_uuid is an existing, previously-unused column - no schema change.
  * The real end-reason for a failed/declined/cancelled call is decided by
    preferring whichever leg's hangup_cause is NOT the generic NORMAL_CLEARING
    (that is what the "innocent" side reports when its bridge partner is the
    one that actually hung up) — verified against real CALL_REJECTED and
    ORIGINATOR_CANCEL pairs. "Was it answered" is independent of hangup_cause:
    true if EITHER leg has a real answer_stamp.
  * Idempotent: a file whose own uuid is already recorded as a row's
    xml_cdr_uuid OR b_leg_uuid is treated as done, so a re-run cannot
    double-count or double-merge. Safe to run on a timer.
  * Files are moved, never deleted - processed/ or skipped/ - so nothing is
    lost and a bad run can be replayed.

Usage:  cdr_ingest.py [--apply] [--limit N]
        without --apply it parses and reports, writing nothing.
"""

import os
import re
import sys
import glob
import json
import shutil
import socket as socketlib
import urllib.parse
import xml.etree.ElementTree as ET

import pymysql

CDR_DIR = "/opt/call-recordings/cdr"
DONE_DIR = os.path.join(CDR_DIR, "processed")
SKIP_DIR = os.path.join(CDR_DIR, "skipped")
ENV_FILE = "/var/www/prod/default-api/.env"
BASE_DOMAIN = "mycountrymobile.com"
NATS_HOST, NATS_PORT = "127.0.0.1", 4222

# Fields the live-push payload carries - a subset of COLS plus the row id,
# shaped to match what the frontend's existing toCallRow() already reads from
# a report/phone-call-list row, so no separate parsing path is needed there.
PUSH_FIELDS = ["xml_cdr_uuid", "b_leg_uuid", "direction", "caller_id_number",
               "destination_number", "display_caller_number", "extension",
               "contact_name", "status", "hangup_cause", "start_stamp",
               "answer_stamp", "end_stamp", "duration", "billsec", "is_missed"]


def room_key_for(db_name):
    """The tenant-domain room every browser session already joins - derived
    from db_name rather than a leg's own domain_name field, which can be
    missing on carrier legs. Matches the "<id>.mycountrymobile.com" shape
    esl-manager and socket-presence-api already key rooms by."""
    tenant = db_name[4:] if db_name.startswith("mcm_") else db_name
    return f"{tenant}.{BASE_DOMAIN}"


def nats_publish(subject, payload_dict):
    """Minimal, dependency-free NATS publish (fire-and-forget, no nats-py
    dependency). Never raises - a failure here is a missed live-UI nudge, not
    a reason to fail call ingestion; the row is already durably written by
    the time this is called."""
    try:
        data = json.dumps(payload_dict).encode("utf-8")
        with socketlib.create_connection((NATS_HOST, NATS_PORT), timeout=1.0) as sock:
            sock.settimeout(1.0)
            sock.recv(4096)  # drain the server's INFO line
            sock.sendall(b'CONNECT {"verbose":false,"pedantic":false}\r\n')
            sock.sendall(f"PUB {subject} {len(data)}\r\n".encode("utf-8") + data + b"\r\n")
    except Exception as exc:
        print(f"  [live push failed, non-fatal]: {exc}")


def push_call_update(db, row_id, fields):
    payload = {k: fields.get(k) for k in PUSH_FIELDS}
    payload["id"] = row_id
    nats_publish("socket.emitRoom", {
        "socketId": room_key_for(db),
        "emitter": "call-history-updated",
        "payload": payload,
    })

# Signaling IPs of carriers this platform actually uses. A leg touching one of
# these on either side is the carrier-facing leg of the pair. Extend this set
# if a new carrier/trunk host shows up - see [[didww-inbound-routing]].
CARRIER_HOSTS = {
    "46.19.210.19", "46.19.209.14", "46.19.210.14", "46.19.212.14", "46.19.213.14",  # DIDWW
    "38.147.130.91", "54.229.21.111",  # 46 Labs
}


def load_env(path):
    env = {}
    with open(path) as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def connect(env, db=None):
    return pymysql.connect(
        host=env["DB_HOST"], port=int(env.get("DB_PORT", 3306)),
        user=env["DB_USER"], password=env["DB_PASSWORD"],
        database=db or env["DB_NAME"], charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor, autocommit=True,
        ssl={"ssl": {}},
    )


def dec(v):
    """CDR values are URL-encoded: '2026-09-01%2008%3A41%3A17', 'sushil%20yadav'."""
    if v is None:
        return None
    return urllib.parse.unquote_plus(v)


def field(root, name):
    el = root.find(f".//{name}")
    if el is None or el.text is None:
        return None
    val = dec(el.text).strip()
    return val or None


def cut(v, n):
    """Columns are narrow (caller_id_number is varchar(16)); never overflow."""
    if v is None:
        return None
    return v[:n]


def _epoch(v):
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
    joined = _epoch(g("cc_queue_joined_epoch")) or _epoch(g("answer_epoch")) \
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


def routing_fields(g):
    """How the queue routed this call, as one JSON object for `call_flow`.
    Only a queue call that carries the picker's stamps gets one; everything
    else keeps NULL, so no row outside a queue changes."""
    if str(g("cc_queue_call") or "").lower() != "true":
        return {}
    polls = g("cc_route_polls")
    if not polls:
        return {}

    def as_int(v):
        try:
            return int(str(v).strip())
        except Exception:
            return None

    def as_list(v):
        return [p for p in str(v or "").split("|") if p]

    record = {
        "round": as_int(g("cc_route_round")),
        "rounds": as_int(g("cc_route_rounds")),
        "skills": as_list(g("cc_route_skills")),
        "caller": as_list(g("cc_route_caller_skill")),
        "bar": as_int(g("cc_route_bar")),
        "dropped": str(g("cc_route_dropped") or "").lower() == "true",
        "waived": str(g("cc_route_waived") or "").lower() == "true",
        "held": as_int(g("cc_route_held")) or 0,
        "polls": as_int(polls) or 0,
        "priority": as_int(g("cc_route_priority")),
        "reason": cut(g("cc_route_reason"), 200),
    }
    return {"call_flow": json.dumps(record, separators=(",", ":"))}


def parse(path):
    """Full raw leg data: DB-column fields plus the extra facts (caller name,
    SIP hosts, signal_bond) needed to classify and merge the pair. Extra keys
    are simply ignored by the COLS-driven insert/update."""
    root = ET.parse(path).getroot()
    g = lambda n: field(root, n)

    uuid = g("uuid")
    if not uuid:
        return None

    domain = g("sip_h_X-Domain") or g("sip_from_host") or g("sip_to_host")
    if domain and not re.match(r"^\d+\.[a-z]", domain):
        domain = None  # an IP host, not a tenant

    start, answer, end = g("start_stamp"), g("answer_stamp"), g("end_stamp")
    hangup = g("hangup_cause")
    direction = (g("direction") or "").capitalize() or None
    # An extension-to-extension call is "inbound" to the switch, but it is an
    # outbound call for the person who dialled. Left as inbound, a colleague who
    # did not pick up was shown as a missed call from yourself.
    if direction == "Inbound" and str(g("local_call_flag") or "").upper() == "Y":
        direction = "Outbound"

    # Same correction, one case wider. local_call_flag is only set for
    # extension-to-extension calls, so a PSTN call the agent dialled kept the
    # switch's "inbound" label, and a failed one was rendered as a missed call
    # from the number the agent had just tried to reach.
    #
    # The caller tells the two apart: on every genuine inbound row the caller is
    # an external number, and on all of the mislabelled ones it was the agent's
    # own extension (1000, 1000_web, 6031...). Verified across the whole table
    # before this rule was written - 11 of 11 mislabelled, 0 of 104 genuine
    # inbound rows affected.
    if direction == "Inbound" and re.match(r"^\d{1,6}(_web)?$", str(g("caller_id_number") or "")):
        direction = "Outbound"

    # The report screen groups calls by display_caller_number (the other
    # party's number). Leaving it null collapses every call into one row.
    # This is the single-leg fallback, used when a pair can't be merged.
    display_caller_number = None
    if direction == "Inbound":
        display_caller_number = g("caller_id_number")
    elif direction == "Outbound":
        display_caller_number = g("destination_number")

    # A call that never got an answer_stamp was not picked up.
    answered = bool(answer)
    status = "COMPLETED" if answered else (hangup or "NO_ANSWER")

    bridge_uuid = cut(g("bridge_uuid"), 36)
    signal_bond = cut(g("signal_bond"), 36)

    return {
        "xml_cdr_uuid": cut(uuid, 36),
        "domain_name": cut(domain, 50),
        "accountcode": cut(g("company_uuid") or g("accountcode"), 50),
        "context": cut(g("context"), 20),
        "direction": cut(direction, 10),
        "caller_id_number": cut(g("caller_id_number"), 16),
        "destination_number": cut(g("destination_number"), 100),
        "extension": cut(g("caller_id_number"), 16),
        "start_stamp": start,
        "answer_stamp": answer,
        "end_stamp": end,
        "duration": int(g("duration") or 0),
        "billsec": int(g("billsec") or 0),
        "hangup_cause": cut(hangup, 20),
        "sipcall_id": cut(g("sip_call_id") or uuid, 40),
        "is_missed": 0 if answered else 1,
        # save-voicemail.lua sets these on the leg that recorded a message:
        # is_voicemail=Y, vm_msgfile=msg_<uuid>.wav, vm_duration=<seconds>.
        # Without them every voicemail was ingested as an ordinary call and the
        # Voicemails tab (which filters is_voicemail) stayed empty forever.
        "is_voicemail": 1 if str(g("is_voicemail") or "").upper() == "Y" else 0,
        "recording_file": cut(g("vm_msgfile"), 50) if str(g("is_voicemail") or "").upper() == "Y" else None,
        # NOT NULL column: 0 when this leg recorded no message.
        "recording_duration": int(g("vm_duration") or 0) if str(g("is_voicemail") or "").upper() == "Y" else 0,
        "status": cut(status, 30),
        "bridge_uuid": bridge_uuid,
        "display_caller_number": cut(display_caller_number, 16),
        "contact_name": cut(g("caller_id_name"), 30),
        "b_leg_uuid": None,
        # not DB columns - used only for leg classification / correlation
        "_sip_from_host": g("sip_from_host"),
        "_sip_to_host": g("sip_to_host"),
        # the uuid to look for a partner by: bridge_uuid only exists once a
        # call actually connects, so a call that never bridged falls back to
        # signal_bond, which is set at call setup regardless of outcome.
        "_correlation_uuid": bridge_uuid or signal_bond,
        # When FreeSWITCH forks a call to several registered endpoints (a ring
        # group), or bridges a transfer, each leg it originates points back at
        # the call that spawned it. Such a leg is a fragment of that call, not a
        # call of its own.
        "_parent_uuid": cut(g("originating_leg_uuid") or g("originator")
                            or g("call_uuid"), 36),
        # The insert reads every column in COLS by name, so the queue columns
        # must exist on every row - blank for an ordinary call.
        "forward_type": None,
        "forward_value": None,
        "forward_name": None,
        "waitsec": None,
        "call_flow": None,
        # Last, so a queue call's own verdict on missed/agent wins over
        # the general rules above.
        **queue_fields(g),
        **routing_fields(g),
    }


COLS = ["xml_cdr_uuid", "domain_name", "accountcode", "context", "direction",
        "caller_id_number", "destination_number", "extension", "start_stamp",
        "answer_stamp", "end_stamp", "duration", "billsec", "hangup_cause",
        "sipcall_id", "is_missed", "is_voicemail", "recording_file", "recording_duration",
        "status", "bridge_uuid", "display_caller_number", "contact_name", "b_leg_uuid",
        "forward_type", "forward_value", "forward_name", "waitsec", "call_flow"]

# Fields a merge is allowed to overwrite on the already-inserted row.
MERGE_COLS = ["direction", "caller_id_number", "destination_number",
              "display_caller_number", "extension", "contact_name",
              "start_stamp", "answer_stamp", "end_stamp", "duration",
              "billsec", "hangup_cause", "status", "is_missed",
              "forward_type", "forward_value", "forward_name", "waitsec", "call_flow"]


def leg_role(leg):
    if leg["_sip_from_host"] in CARRIER_HOSTS or leg["_sip_to_host"] in CARRIER_HOSTS:
        return "carrier"
    return "user"


def merge_fields(carrier, user):
    """Combine one carrier-facing leg and one user-facing leg of the same
    call into the single row the UI should show."""
    direction = carrier["direction"] or user["direction"]

    if direction == "Inbound":
        caller_id_number = carrier["caller_id_number"]
        destination_number = carrier["destination_number"]
        display_caller_number = carrier["caller_id_number"]
    else:  # Outbound
        caller_id_number = carrier["caller_id_number"]
        destination_number = user["destination_number"]
        display_caller_number = user["destination_number"]

    extension = (user["caller_id_number"] or "").replace("_web", "") or None
    contact_name = user["contact_name"] or carrier["contact_name"]

    starts = [s for s in [carrier["start_stamp"], user["start_stamp"]] if s]
    ends = [e for e in [carrier["end_stamp"], user["end_stamp"]] if e]
    answers = [a for a in [carrier["answer_stamp"], user["answer_stamp"]] if a]
    start_stamp = min(starts) if starts else None
    end_stamp = max(ends) if ends else None
    answer_stamp = min(answers) if answers else None
    answered = bool(answer_stamp)

    # The real reason it ended: whichever side isn't the generic teardown
    # NORMAL_CLEARING is the one that actually explains it (declined,
    # cancelled, busy, no route, temporary failure).
    c_cause, u_cause = carrier["hangup_cause"], user["hangup_cause"]
    if c_cause and c_cause != "NORMAL_CLEARING":
        hangup_cause = c_cause
    elif u_cause and u_cause != "NORMAL_CLEARING":
        hangup_cause = u_cause
    else:
        hangup_cause = c_cause or u_cause

    status = "COMPLETED" if answered else (hangup_cause or "NO_ANSWER")
    duration = max(carrier["duration"] or 0, user["duration"] or 0)

    # The queue is stamped on whichever leg entered it - the carrier's leg
    # for a call from outside. Carrying it through is what stops the merge
    # from nulling out the attribution the insert just wrote.
    queued = carrier if carrier.get("forward_type") else user
    is_missed = 0 if answered else 1
    if queued.get("forward_type") == "QUEUE":
        is_missed = queued.get("is_missed", is_missed)
    billsec = max(carrier["billsec"] or 0, user["billsec"] or 0)

    return {
        "direction": cut(direction, 10),
        "caller_id_number": cut(caller_id_number, 16),
        "destination_number": cut(destination_number, 100),
        "display_caller_number": cut(display_caller_number, 16),
        "extension": cut(extension, 16),
        "contact_name": cut(contact_name, 30),
        "start_stamp": start_stamp,
        "answer_stamp": answer_stamp,
        "end_stamp": end_stamp,
        "duration": duration,
        "billsec": billsec,
        "hangup_cause": cut(hangup_cause, 20),
        "status": cut(status, 30),
        "is_missed": is_missed,
        "forward_type": queued.get("forward_type"),
        "forward_value": queued.get("forward_value"),
        "forward_name": queued.get("forward_name"),
        "waitsec": queued.get("waitsec"),
        "call_flow": queued.get("call_flow"),
    }


EXTENSION_RE = re.compile(r"^\d{2,7}$")

# A WebRTC session token ("13h65n26", "t1qt1rhg") - eight lower-case alphanumerics
# with at least one letter, so a real 8-digit number is never mistaken for one.
# FreeSWITCH uses it as the "destination" of a leg it originates towards a browser
# endpoint; it is not a number anyone dialled and must never be shown as one.
SESSION_TOKEN_RE = re.compile(r"^(?=.*[a-z])[a-z0-9]{8}$")


def strip_web(v):
    """A WebRTC registration is "<extension>_web"; the extension is the part
    before the suffix. merge_fields() already does this for carrier calls - the
    internal path needs it too, or the reports show "3639_web" as the number."""
    return ((v or "").replace("_web", "")) or None


def is_child_leg(leg):
    """A leg FreeSWITCH originated towards a browser endpoint as part of another
    call - a ring-group fork, or a transfer leg.

    These are why the call list filled up with rows like "7242 -> 13h65n26":
    one inbound call ringing three extensions left three extra rows, each
    showing a session token where the other party should be. The parent call is
    already recorded on its own row, so the fragment is stored but hidden.
    """
    parent = leg.get("_parent_uuid")
    if not parent or parent == leg["xml_cdr_uuid"]:
        return False
    if not SESSION_TOKEN_RE.match(leg["destination_number"] or ""):
        return False
    # Only fragments of an EXTERNAL call, or of a transfer. The identical shape
    # in the "internal" context is the receiving leg of an extension-to-extension
    # call, which split_internal_legs() already folds into the originating leg -
    # hiding it here as well would erase the whole call whenever the two legs
    # happen to arrive in the other order.
    if leg["context"] in ("public", "xfer"):
        return True
    # An internal ring attempt that never answered, so nothing was said on it:
    # the colleague was offline or did not pick up and the caller's own row
    # already tells that story (it went to voicemail, or was a missed call).
    # Left visible it showed up as "5541 -> atod1uh9", a session token.
    return leg["context"] == "internal" and not leg.get("answer_stamp")


def split_internal_legs(x, y):
    """Return (originating, receiving) for an extension-to-extension call, or
    None when this pair is not one.

    Neither leg of an internal call touches a carrier, so leg_role() calls both
    "user" and the carrier/user merge above cannot fire - which is why every
    internal call was landing as TWO rows. Direction tells the two sides apart:
    FreeSWITCH labels the leg arriving from the caller's phone "inbound" and the
    leg it originates towards the callee "outbound".

    Only the originating leg knows both real extensions. On the receiving leg
    the destination is a WebRTC session token ("t1qt1rhg"), which is what was
    being written into display_caller_number and shown as the other party."""
    if leg_role(x) != "user" or leg_role(y) != "user":
        return None
    if x["direction"] == "Inbound" and y["direction"] == "Outbound":
        a, b = x, y
    elif y["direction"] == "Inbound" and x["direction"] == "Outbound":
        a, b = y, x
    else:
        return None
    # The dialled number must be an extension, not an E.164 number: an external
    # call whose carrier leg simply has not arrived yet must not be swept up.
    if not EXTENSION_RE.match(a["destination_number"] or ""):
        return None
    return a, b


def merge_internal_fields(a, b):
    """The single row an extension-to-extension call should produce.

    direction is "Local" - the value the existing internal-call rows already
    carry and the one report/local-call-list selects on. Keeping the raw
    per-leg direction is what filed a call the user PLACED as an inbound one,
    and - when it went unanswered, so billsec = 0 - as a MISSED one."""
    caller = strip_web(a["caller_id_number"])
    callee = a["destination_number"] or strip_web(b["caller_id_number"])
    # As in merge_fields: whichever leg entered the queue carries the
    # attribution, and the merge has to preserve it.
    queued = a if a.get("forward_type") else b

    starts = [s for s in (a["start_stamp"], b["start_stamp"]) if s]
    ends = [e for e in (a["end_stamp"], b["end_stamp"]) if e]
    answers = [t for t in (a["answer_stamp"], b["answer_stamp"]) if t]
    answer_stamp = min(answers) if answers else None
    answered = bool(answer_stamp)

    # Same rule as merge_fields: the side that is not reporting the generic
    # teardown is the one that explains the outcome. Here that is usually the
    # receiving leg (declined / busy / unavailable).
    a_cause, b_cause = a["hangup_cause"], b["hangup_cause"]
    if b_cause and b_cause != "NORMAL_CLEARING":
        hangup_cause = b_cause
    elif a_cause and a_cause != "NORMAL_CLEARING":
        hangup_cause = a_cause
    else:
        hangup_cause = b_cause or a_cause

    return {
        "direction": "Local",
        "caller_id_number": cut(caller, 16),
        "destination_number": cut(callee, 100),
        # The caller's extension, matching how the existing Local rows are keyed
        # - never the receiving leg's session token.
        "display_caller_number": cut(caller, 16),
        # Left blank on every Local row until now, which is why per-user report
        # filtering could never attribute an internal call to anybody.
        "extension": cut(caller, 16),
        "contact_name": cut(a["contact_name"] or b["contact_name"], 30),
        "start_stamp": min(starts) if starts else None,
        "answer_stamp": answer_stamp,
        "end_stamp": max(ends) if ends else None,
        "duration": max(a["duration"] or 0, b["duration"] or 0),
        "billsec": max(a["billsec"] or 0, b["billsec"] or 0),
        "hangup_cause": cut(hangup_cause, 20),
        "status": cut("COMPLETED" if answered else (hangup_cause or "NO_ANSWER"), 30),
        "is_missed": (queued.get("is_missed", 0 if answered else 1)
                      if queued.get("forward_type") == "QUEUE"
                      else (0 if answered else 1)),
        "forward_type": queued.get("forward_type"),
        "forward_value": queued.get("forward_value"),
        "forward_name": queued.get("forward_name"),
        "waitsec": queued.get("waitsec"),
        "call_flow": queued.get("call_flow"),
    }


def find_leg_file(uuid):
    matches = glob.glob(os.path.join(DONE_DIR, f"*{uuid}*.cdr.xml"))
    return matches[0] if matches else None


def main():
    apply_ = "--apply" in sys.argv
    limit = None
    if "--limit" in sys.argv:
        limit = int(sys.argv[sys.argv.index("--limit") + 1])

    env = load_env(ENV_FILE)
    main_db = connect(env)

    with main_db.cursor() as cur:
        cur.execute("select uuid, db_name from companies where db_name is not null and db_name <> ''")
        by_uuid = {r["uuid"]: r["db_name"] for r in cur.fetchall()}

    files = sorted(glob.glob(os.path.join(CDR_DIR, "*.cdr.xml")))
    if limit:
        files = files[:limit]

    stats = {"inserted": 0, "merged": 0, "internal": 0, "child_legs": 0, "already": 0, "no_tenant": 0, "bad": 0}
    conns = {}

    for path in files:
        try:
            row = parse(path)
        except Exception as exc:
            print(f"  unparsable {os.path.basename(path)}: {exc}")
            stats["bad"] += 1
            continue
        if not row:
            stats["bad"] += 1
            continue

        db = by_uuid.get(row["accountcode"] or "")
        if not db and row["domain_name"]:
            tenant = row["domain_name"].split(".")[0]
            cand = f"mcm_{tenant}"
            if cand in set(by_uuid.values()):
                db = cand
        if not db:
            stats["no_tenant"] += 1
            if apply_:
                os.makedirs(SKIP_DIR, exist_ok=True)
                shutil.move(path, os.path.join(SKIP_DIR, os.path.basename(path)))
            continue

        if db not in conns:
            conns[db] = connect(env, db)
        conn = conns[db]

        with conn.cursor() as cur:
            cur.execute(
                "select 1 from call_history where xml_cdr_uuid = %s or b_leg_uuid = %s limit 1",
                (row["xml_cdr_uuid"], row["xml_cdr_uuid"]),
            )
            if cur.fetchone():
                stats["already"] += 1
                if apply_:
                    os.makedirs(DONE_DIR, exist_ok=True)
                    shutil.move(path, os.path.join(DONE_DIR, os.path.basename(path)))
                continue

            partner_row = None
            partner_raw = None
            if row["_correlation_uuid"]:
                cur.execute(
                    "select * from call_history where xml_cdr_uuid = %s limit 1",
                    (row["_correlation_uuid"],),
                )
                partner_row = cur.fetchone()
                if partner_row:
                    partner_path = find_leg_file(row["_correlation_uuid"])
                    if partner_path:
                        try:
                            partner_raw = parse(partner_path)
                        except Exception:
                            partner_raw = None

            # A leg that recorded a voicemail is an event of its own: it keeps
            # its row (with the message as its recording) rather than being
            # folded into the other party's row, where a call recording and
            # the message would compete for the one recording_file column.
            voicemail_leg = bool(row.get("is_voicemail")) or bool((partner_raw or {}).get("is_voicemail"))
            if partner_row and partner_raw and not voicemail_leg:
                role_incoming = leg_role(row)
                role_partner = leg_role(partner_raw)
                if {role_incoming, role_partner} == {"carrier", "user"}:
                    carrier = row if role_incoming == "carrier" else partner_raw
                    user = row if role_incoming == "user" else partner_raw
                    merged = merge_fields(carrier, user)
                    if apply_:
                        set_clause = ", ".join(f"`{c}` = %s" for c in MERGE_COLS)
                        cur.execute(
                            f"update call_history set {set_clause}, `b_leg_uuid` = %s where xml_cdr_uuid = %s",
                            [merged[c] for c in MERGE_COLS] + [row["xml_cdr_uuid"], row["_correlation_uuid"]],
                        )
                        os.makedirs(DONE_DIR, exist_ok=True)
                        shutil.move(path, os.path.join(DONE_DIR, os.path.basename(path)))
                        push_call_update(db, partner_row["id"],
                                          {**merged, "xml_cdr_uuid": row["_correlation_uuid"],
                                           "b_leg_uuid": row["xml_cdr_uuid"]})
                    stats["merged"] += 1
                    continue

                internal = split_internal_legs(row, partner_raw)
                if internal:
                    merged = merge_internal_fields(*internal)
                    if apply_:
                        set_clause = ", ".join(f"`{c}` = %s" for c in MERGE_COLS)
                        cur.execute(
                            f"update call_history set {set_clause}, `b_leg_uuid` = %s where xml_cdr_uuid = %s",
                            [merged[c] for c in MERGE_COLS] + [row["xml_cdr_uuid"], row["_correlation_uuid"]],
                        )
                        os.makedirs(DONE_DIR, exist_ok=True)
                        shutil.move(path, os.path.join(DONE_DIR, os.path.basename(path)))
                        push_call_update(db, partner_row["id"],
                                          {**merged, "xml_cdr_uuid": row["_correlation_uuid"],
                                           "b_leg_uuid": row["xml_cdr_uuid"]})
                    stats["internal"] += 1
                    continue

                # ambiguous role pairing (both carrier, or a user pair that is
                # not extension-to-extension) - fall through to a plain solo
                # insert rather than guess a merge

            # b_leg_uuid stays NULL on a solo insert - pre-filling it with the
            # expected partner's uuid made the idempotency check below treat
            # the REAL partner's arrival as "already present" and skip the
            # merge entirely, permanently stranding the call as two rows (or
            # one row stuck with raw, unmerged leg data). xml_cdr_uuid alone
            # already prevents a re-processed file from double-counting.
            # Stored, never shown: keeping the row means nothing is lost and the
            # decision is reversible, while every report already filters on
            # is_deleted.
            child = is_child_leg(row)
            if child:
                row = {**row, "is_deleted": "Y"}
                stats["child_legs"] += 1

            if apply_:
                insert_cols = COLS + (["is_deleted"] if child else [])
                cols = ", ".join(f"`{c}`" for c in insert_cols)
                marks = ", ".join(["%s"] * len(insert_cols))
                cur.execute(f"insert into call_history ({cols}) values ({marks})",
                            [row[c] for c in insert_cols])
                os.makedirs(DONE_DIR, exist_ok=True)
                shutil.move(path, os.path.join(DONE_DIR, os.path.basename(path)))
                push_call_update(db, cur.lastrowid, row)
            stats["inserted"] += 1

    verb = "inserted" if apply_ else "would insert"
    mverb = "merged" if apply_ else "would merge"
    print(f"  files seen:        {len(files)}")
    print(f"  {verb}:{' ' * (17 - len(verb))}{stats['inserted']}")
    print(f"  {mverb}:{' ' * (17 - len(mverb))}{stats['merged']}")
    iverb = "merged internal" if apply_ else "would merge internal"
    print(f"  {iverb}:{' ' * max(1, 17 - len(iverb))}{stats['internal']}")
    print(f"  child legs hidden: {stats['child_legs']}")
    print(f"  already present:   {stats['already']}")
    print(f"  no tenant (skipped): {stats['no_tenant']}")
    print(f"  unparsable:        {stats['bad']}")
    if not apply_:
        print("  DRY RUN - nothing written, no files moved")


if __name__ == "__main__":
    main()
