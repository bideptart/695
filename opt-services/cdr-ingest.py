#!/usr/bin/env python3
# records-lane-installed 20260915-103346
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
    lost and a bad run can be replayed. A file the database refuses goes to
    poison/ (15 Sep 2026) instead of stopping every tenant's call history.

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
import urllib.request
import xml.etree.ElementTree as ET

import pymysql

# MCM_CDR_PARK (2 Oct 2026): Call Park in the call records, see cdr_park.py.
# The loader must keep running if that file is ever missing.
try:
    import cdr_park
except Exception as _park_import_error:
    cdr_park = None
    print(f"  cdr_park unavailable, park is not recorded: {_park_import_error}")

CDR_DIR = "/opt/call-recordings/cdr"
DONE_DIR = os.path.join(CDR_DIR, "processed")
SKIP_DIR = os.path.join(CDR_DIR, "skipped")
# 15 Sep 2026: a file the database refuses (1406 "Data too long" and the like) or that
# fails MAX_RETRIES runs in a row is moved here instead of aborting every run. Nothing is
# deleted; poison.log next to the files says why each one is there.
POISON_DIR = os.path.join(CDR_DIR, "poison")
RETRY_FILE = os.path.join(CDR_DIR, ".retries.json")
MAX_RETRIES = 3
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


# MCM_MISSED_ALERT_V1 - tell default-api when a PERSON missed a call.
MISSED_ALERT_URL = "http://127.0.0.1:3000/api/internal/missed-call"
MISSED_ALERT_TIMEOUT = 4.0


# MCM_MISSED_ALERT_V2 - which extension a leg rang, labelled or not.
#
# The switch sends X-ForwardType only on legs it routes itself. In production
# an inbound leg carries either QUEUE or no label at all, and a call that rings
# one person's phone arrives unlabelled with that person's number in the row's
# `extension` column. V1 demanded forward_type == "EXTENSION", which no live
# row has ever carried, so no alert could fire. Trust the label when there is
# one; fall back to `extension` when there is none.
#
# `extension` is not always an extension - on some legs it holds the caller's
# own number - so the value must look like one. A value that is not a person's
# extension is harmless: default-api looks the person up and sends nothing when
# there is no match.
# MCM_MISSED_ALERT_LOCAL_V2: why a colleague's call can go unanswered.
COLLEAGUE_MISSED_CAUSES = {
    "ORIGINATOR_CANCEL", "NO_ANSWER", "NO_USER_RESPONSE", "USER_BUSY", "CALL_REJECTED",
    "USER_NOT_REGISTERED", "SUBSCRIBER_ABSENT", "ALLOTTED_TIMEOUT", "RECOVERY_ON_TIMER_EXPIRE",
    "NORMAL_CLEARING",
}


def colleague_missed_leg(r):
    """MCM_MISSED_ALERT_LOCAL_V2: the caller's own leg of an extension-to-extension
    call that nobody answered - the only visible row such a call leaves."""
    if not r:
        return False
    if (str(r.get("direction") or "") not in ("Outbound", "Local")  # MCM_CDR_INTERNAL_DIR_V1
            or str(r.get("context") or "") != "internal"):
        return False
    caller = str(r.get("caller_id_number") or "").replace("_web", "").strip()
    callee = str(r.get("destination_number") or "").strip()
    if not re.match(r"^\d{2,7}$", caller) or not re.match(r"^\d{2,7}$", callee) or caller == callee:
        return False
    if r.get("answer_stamp") or str(r.get("forward_type") or "").strip():
        return False
    try:
        if int(r.get("billsec") or 0) > 0 or int(r.get("is_voicemail") or 0) == 1:
            return False
    except (TypeError, ValueError):
        return False
    if str(r.get("is_deleted") or "N").upper() == "Y" or not str(r.get("accountcode") or "").strip():
        return False
    return str(r.get("hangup_cause") or "").upper() in COLLEAGUE_MISSED_CAUSES


def person_extension(r):
    """The extension of the one person this leg rang, or None."""
    if not r:
        return None
    label = str(r.get("forward_type") or "").strip().upper()
    local = str(r.get("direction") or "") == "Local" or colleague_missed_leg(r)
    if label in ("EXTENSION", "PERSON_DEVICE"):
        candidate = str(r.get("forward_value") or "").strip()
    elif label == "" and local:
        # MCM_MISSED_ALERT_LOCAL_V1: on an extension-to-extension row `extension`
        # is the caller; the person it rang is destination_number.
        candidate = str(r.get("destination_number") or "").strip()
    elif label == "":
        candidate = str(r.get("extension") or "").strip()
    else:  # QUEUE, MENU, CAMPAIGN, VOICEMAIL, ... - never one person's call
        return None
    return candidate if re.match(r"^\d{2,7}$", candidate) else None


def is_person_missed_call(r):
    """True when this call_history row is an inbound call to one person's
    extension that nobody answered. Queue / department / menu / campaign /
    voicemail legs, blocked callers, hidden ring-group child legs and the
    caller's own outbound calls all answer False."""
    if not r:
        return False
    if colleague_missed_leg(r):
        return True
    direction = str(r.get("direction") or "")
    if direction not in ("Inbound", "Local"):
        return False
    if direction == "Local":
        # MCM_MISSED_ALERT_LOCAL_V1: a colleague's call nobody answered is a
        # missed call for the person it rang - not when someone rang themselves.
        caller = str(r.get("caller_id_number") or "").replace("_web", "").strip()
        if caller and caller == str(r.get("destination_number") or "").strip():
            return False
    try:
        if int(r.get("is_missed") or 0) != 1:
            return False
        if int(r.get("is_voicemail") or 0) == 1:
            return False
    except (TypeError, ValueError):
        return False
    if str(r.get("is_deleted") or "N").upper() == "Y":
        return False
    if person_extension(r) is None:
        return False
    if str(r.get("status") or "").upper() in ("BLOCKED", "SPAM"):
        return False
    return True


def missed_alert_decision(before, after):
    """The alert body for the row `after`, or None. `before` is what the row
    said in the database before this write (None on a fresh insert): a call
    that already counted as a person's missed call is not alerted twice."""
    if not is_person_missed_call(after):
        return None
    if is_person_missed_call(before):
        return None
    if str(after.get("direction") or "") == "Local" or colleague_missed_leg(after):
        # MCM_MISSED_ALERT_LOCAL_V1: no outside number was dialled, and the
        # caller is a colleague whose name the account already knows.
        caller = str(after.get("caller_id_number") or "").replace("_web", "").strip()
        return {
            "company_uuid": str(after.get("accountcode") or ""),
            "call_uuid": str(after.get("xml_cdr_uuid") or ""),
            "extension": person_extension(after) or "",
            "from": caller,
            "from_name": "",
            "did": "",
            "time": str(after.get("start_stamp") or ""),
            "hangup_cause": str(after.get("hangup_cause") or ""),
            "_local": True,
        }
    return {
        "company_uuid": str(after.get("accountcode") or ""),
        "call_uuid": str(after.get("xml_cdr_uuid") or ""),
        "extension": person_extension(after) or "",
        "from": str(after.get("display_caller_number") or after.get("caller_id_number") or ""),
        "from_name": str(after.get("contact_name") or ""),
        "did": str(after.get("caller_destination") or after.get("destination_number") or ""),
        "time": str(after.get("start_stamp") or ""),
        "hangup_cause": str(after.get("hangup_cause") or ""),
    }


def missed_call_alert(env, before, after):
    """POST the alert when the decision says so. Never raises."""
    body = missed_alert_decision(before, after)
    if not body:
        return
    tag = f"  [missed-call alert] {body['call_uuid']} ext={body['extension']} from={body['from'] or 'unknown'}:"
    if not body["company_uuid"] or not body["call_uuid"]:
        print(f"{tag} skipped, no company or call uuid on the row")
        return
    secret = (env or {}).get("PRIVATE_CALL_SECRET", "")
    if not secret:
        print(f"{tag} skipped, PRIVATE_CALL_SECRET is not in the env file")
        return
    if body.pop("_local", False):
        body["from_name"] = colleague_name(env, body["company_uuid"], body["from"])
    try:
        data = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(MISSED_ALERT_URL, data=data, method="POST")
        req.add_header("Content-Type", "application/json")
        req.add_header("Authorization", "Bearer " + secret)
        with urllib.request.urlopen(req, timeout=MISSED_ALERT_TIMEOUT) as resp:
            answer = resp.read(400).decode("utf-8", "replace")
        print(f"{tag} posted, {answer[:200]}")
    except Exception as exc:  # a lost alert is one line, never a lost row
        print(f"{tag} not delivered ({exc})")

def colleague_name(env, company_uuid, extension):
    """MCM_MISSED_ALERT_LOCAL_V1: the caller's name, from their extension.
    Blank when it cannot be read - the alert then names the extension alone."""
    if not company_uuid or not re.match(r"^\d{2,7}$", str(extension or "")):
        return ""
    conn = None
    try:
        conn = connect(env)
        with conn.cursor() as cur:
            cur.execute(
                "select first_name, last_name from users"
                " where company_uuid = %s and extension = %s and deleted_at is null limit 1",
                (company_uuid, extension),
            )
            row = cur.fetchone()
        if not row:
            return ""
        if isinstance(row, dict):
            first, last = row.get("first_name"), row.get("last_name")
        else:
            first, last = row[0], row[1]
        return f"{first or ''} {last or ''}".strip()[:60]
    except Exception:
        return ""
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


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


# Carrier routing prefixes the switch glues onto a dialled number
# (mycountrymobile_db.providers.add_prefix). Defaults are the values on record
# 14 Sep 2026; main() refreshes them from the table on every run.
ROUTING_PREFIXES = ("77701", "6732")


def load_routing_prefixes(main_db):
    """Read providers.add_prefix so a new carrier prefix is picked up without a
    code change. Keeps the defaults on any error."""
    global ROUTING_PREFIXES
    try:
        with main_db.cursor() as cur:
            cur.execute("select distinct add_prefix from providers where add_prefix is not null and add_prefix <> ''")
            found = sorted({str(r["add_prefix"]).strip() for r in cur.fetchall() if str(r["add_prefix"]).strip()}, key=len, reverse=True)
        if found:
            ROUTING_PREFIXES = tuple(found)
    except Exception as exc:
        print(f"  routing prefixes: keeping defaults ({exc})")


def strip_routing_prefix(number, dial_prefix=None):
    """The number as dialled, with the carrier routing prefix taken back off.

    The carrier is sent "77701916393805278"; the person dialled 916393805278.
    Storing the carrier form made the call-log report group, search and export
    on a number nobody recognises (14 Sep 2026, audit 10.1); the website hid it
    on display, which is why it went unnoticed.

    Two rules, in order. (1) When this leg recorded the prefix it used
    (`dial_prefix`), remove exactly that, repeatedly for a re-processed leg,
    never below 7 remaining digits. (2) Otherwise - the leg that stores the
    number is often not the leg that dialled the carrier - remove a known
    provider prefix only when the value is all digits and at least 10 digits
    remain. A real number cannot satisfy (2): a Kazakh mobile is 77701 plus six
    digits, Brunei is 673 plus seven. Anything else is returned unchanged."""
    v = str(number or "").strip()
    if not v:
        return number
    p = str(dial_prefix or "").strip()
    if p:
        while v.startswith(p) and len(v) - len(p) >= 7:
            v = v[len(p):]
    if v.isdigit():
        for known in ROUTING_PREFIXES:
            while v.startswith(known) and len(v) - len(known) >= 10:
                v = v[len(known):]
    return v if v != str(number or "").strip() else number


def _epoch(v):
    """A CDR epoch is text, absent, or the literal "0" for "never happened"."""
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return 0


def quality_fields(g):
    """Audio quality, as FreeSWITCH already measured it.

    The RTP stack computes a MOS estimate, a quality percentage, jitter variance
    and a skipped-packet count for every leg that carried audio, and
    mod_xml_cdr has been writing them into every CDR all along - 1,507 of the
    2,170 files in the archive carry them, 1,135 with a MOS. Nothing had ever
    read them, so no screen could say why a call sounded bad.

    Returns {} for a leg that carried no RTP - a loopback leg, a call that never
    answered. The defaults in parse() then leave the columns NULL, which is the
    honest answer: zero would read as total silence rather than as "not
    measured", and would drag every average down.
    """
    def as_float(v):
        try:
            return round(float(v), 2)
        except (TypeError, ValueError):
            return None

    def as_int(v):
        try:
            return int(v)
        except (TypeError, ValueError):
            return None

    mos = as_float(g("rtp_audio_in_mos"))
    if mos is None:
        return {}

    received = as_int(g("rtp_audio_in_packet_count")) or 0
    # Packets FreeSWITCH had to CONCEAL - the ones that were missing or too late
    # to play. This is the loss the caller actually heard, and it tracks MOS and
    # quality_percentage. `skip_packet_count`, used here until 15 Sep 2026, does
    # NOT: it counts packets the jitter buffer skipped for legitimate reasons
    # (comfort noise, silence suppression, DTMF), so it read 100% loss on 158
    # flawless calls and understated the calls that genuinely sounded bad.
    flaws = as_int(g("rtp_audio_in_flaw_total")) or 0
    # No packets in this direction = not measured. NULL, never 100%.
    loss = round(flaws * 100.0 / received, 2) if received else None

    # quality figures clamped to their column ranges
    def clamp(v, hi):
        if v is None:
            return None
        return hi if v > hi else (0.0 if v < 0 else v)

    return {
        "mos": clamp(mos, 9.99),
        "quality_percentage": clamp(as_float(g("rtp_audio_in_quality_percentage")), 100.0),
        "jitter_ms": clamp(as_float(g("rtp_audio_in_jitter_max_variance")), 999999.99),
        "packet_loss_pct": clamp(loss, 100.0),
        "rtp_packets": min(received, 4294967295) or None,
    }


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

    # A return call for an in-queue callback: the caller already waited on the
    # original call, and that wait is part of this interaction. Only when the
    # wait on THIS leg was measured - a missing measurement plus a number is
    # still a missing measurement.
    before = _epoch(g("cc_callback_wait_before"))
    if waited is not None and before > 0 and str(g("cc_callback_return") or "") == "1":
        waited += before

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


def queue_exit_kind(g):
    """How a queue call left the queue without an agent, if it did.

    None for an answered call, for a caller who hung up, and for a leg with
    no hang-up disposition at all. Otherwise where the queue sent them:
    "voicemail", "menu", "extension", or "timeout" when it gave up and the
    call simply ended."""
    if str(g("cc_queue_call") or "").lower() != "true":
        return None
    if str(g("cc_agent_bridged") or "").lower() == "true":
        return None
    if str(g("cc_callback_requested") or "").lower() == "true":
        return "callback"
    if str(g("is_voicemail") or "").upper() == "Y" or g("vm_target_extension"):
        return "voicemail"
    if str(g("last_app") or "").strip().lower() == "ivr" or g("ivr_menu_status"):
        return "menu"
    disposition = str(g("sip_hangup_disposition") or "").strip().lower()
    if not disposition.startswith("send_"):
        return None
    if str(g("hangup_after_bridge") or "").lower() == "true" and \
            str(g("last_bridge_hangup_cause") or "").upper() == "NORMAL_CLEARING":
        return "extension"
    return "timeout"


def route_rows(raw):
    """Per-requirement routing rows stamped by callcenter-queue.lua as JSON.
    Cap the LIST, never the string: a truncated JSON string cannot be parsed.
    lunajson encodes an empty Lua table as {} not [], so skills is normalised."""
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except Exception:
        return []
    if not isinstance(parsed, list):
        return []
    out = []
    for row in parsed[:8]:
        if not isinstance(row, dict):
            continue
        skills = row.get("skills")
        try:
            bar = int(row.get("bar"))
        except Exception:
            bar = None
        out.append({
            "category": str(row.get("category") or ""),
            "skills": [str(s) for s in skills] if isinstance(skills, list) else [],
            "bar": bar,
            "state": str(row.get("state") or ""),
            "caller": bool(row.get("caller")),
        })
    return out


def routing_fields(g):
    """How the queue routed this call, as one JSON object for `call_flow`.
    Only a queue call that carries the picker's stamps gets one; everything
    else keeps NULL, so no row outside a queue changes."""
    if str(g("cc_queue_call") or "").lower() != "true":
        return {}
    polls = g("cc_route_polls")
    exit_kind = queue_exit_kind(g)
    if not polls and not exit_kind:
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
    rows = route_rows(g("cc_route_rows"))
    if rows:
        record["rows"] = rows
    if exit_kind:
        # Sent on rather than given up: its own class in every report.
        record["flow_out"] = True
        record["exit"] = exit_kind
    callback = callback_record(g)
    if callback:
        record["callback"] = callback
    return {"call_flow": json.dumps(record, separators=(",", ":"))}


def callback_record(g):
    """The in-queue callback this leg belongs to, if any, as one small object.
    {} for every other call."""
    def as_int(v):
        try:
            return int(str(v).strip())
        except Exception:
            return None

    if str(g("cc_callback_requested") or "").lower() == "true":
        return {
            "requested": True,
            "id": cut(g("cc_callback_id"), 40),
            "number": cut(g("cc_callback_number"), 20),
            "position": as_int(g("cc_callback_position")),
            "waited": as_int(g("cc_callback_waited")),
        }
    if str(g("cc_callback_return") or "") == "1":
        accepted = str(g("cc_queue_call") or "").lower() == "true"
        out = {"return": True, "id": cut(g("cc_callback_id"), 40), "accepted": accepted}
        if accepted:
            out["wait_before"] = as_int(g("cc_callback_wait_before")) or 0
            joined = _epoch(g("cc_queue_joined_epoch"))
            reached = _epoch(g("cc_bridge_answer_epoch"))
            out["wait_after"] = reached - joined if (joined and reached >= joined) else None
        else:
            out["outcome"] = cut(g("cc_callback_outcome"), 20) or "no_input"
        return out
    return {}


def callback_fields(g):
    """A return call the customer did not accept never ran the queue script,
    so routing_fields() has nothing for it; this gives it its callback mark
    and nothing else. {} for every other call."""
    if str(g("cc_callback_return") or "") != "1":
        return {}
    if str(g("cc_queue_call") or "").lower() == "true":
        return {}
    record = callback_record(g)
    if not record:
        return {}
    return {"call_flow": json.dumps({"callback": record}, separators=(",", ":"))}


def engine_leg(g):
    """The customer's leg of a server-placed (engine) campaign call: outbound,
    carrying the engine's own sip id (X-cid) and the originate's
    forward_type=CAMPAIGN, and not spawned by another leg. The agent's leg
    carries the same X-cid and campaign headers but never forward_type; a
    browser-dialled carrier leg has no X-cid."""
    return (str(g("direction") or "").lower() == "outbound"
            and bool(g("sip_h_X-cid"))
            and str(g("forward_type") or "").upper() == "CAMPAIGN"
            and not g("originating_leg_uuid"))


def billed_seconds(billsec, first_block, next_block):
    """Seconds charged for a connected call under a rate card: the whole first
    block as soon as the call connects, then whole progressive blocks."""
    try:
        billsec = int(billsec or 0)
    except (TypeError, ValueError):
        billsec = 0
    if billsec <= 0:
        return 0
    first = _epoch(first_block) or 1
    step = _epoch(next_block) or first
    if billsec <= first:
        return first
    return first + (-(-(billsec - first) // step)) * step


def campaign_cost(g):
    """cost (buy side) and charge (sell side) from the rates the originate
    exports on the leg. {} when the leg carries no rate."""
    def as_rate(v):
        try:
            return float(v)
        except (TypeError, ValueError):
            return None

    sell, buy = as_rate(g("sell_rate")), as_rate(g("buy_rate"))
    if sell is None and buy is None:
        return {}
    billsec = _epoch(g("billsec"))
    out = {}
    if buy is not None:
        out["cost"] = round(buy * billed_seconds(billsec, g("buy_billingblock"), g("buy_progbillingblock")) / 60.0, 3)
    if sell is not None:
        free = str(g("outbound_charge_type") or "").upper() == "FREE"
        out["charge"] = 0.0 if free else round(sell * billed_seconds(billsec, g("sell_billingblock"), g("sell_prog_billingblock")) / 60.0, 3)
    return out


def campaign_fields(g, row):
    """What a campaign leg records that an ordinary leg does not. {} for every
    other leg, so nothing outside a campaign changes. `row` is the leg as
    parsed so far (the queue and routing fields already applied)."""
    campaign_uuid = g("sip_h_X-CampaignUuid")
    if not campaign_uuid:
        return {}
    out = {
        "campaign_number_uuid": cut(g("sip_h_X-CampaignNumberUuid"), 36),
        "campaign_type": cut(g("sip_h_X-CampaignType"), 100),
    }
    if not engine_leg(g):
        return out

    bridged = _epoch(g("bridge_epoch")) > 0 or str(g("cc_agent_bridged") or "").lower() == "true"
    agent = None
    for candidate in (g("agent_extension"), g("cc_agent")):
        candidate = re.sub(r"_web$|_hw$", "", str(candidate or "")).split("@")[0].strip()
        if re.match(r"^\d{2,7}$", candidate):
            agent = candidate
            break
    started = _epoch(g("bridge_epoch"))
    ended = _epoch(g("end_epoch"))
    talk = ended - started if (bridged and started and ended >= started) else 0

    try:
        flow = json.loads(row.get("call_flow") or "{}")
        if not isinstance(flow, dict):
            flow = {}
    except Exception:
        flow = {}
    flow["campaign"] = {
        "uuid": cut(campaign_uuid, 40),
        "number_uuid": out["campaign_number_uuid"],
        "type": out["campaign_type"],
        "name": cut(g("sip_h_X-CampaignName"), 100),
        "contact_uuid": cut(g("sip_h_X-ContactUuid"), 40),
        "sip_call_id": cut(g("sip_h_X-cid"), 40),
        "bridged": bridged,
        "talk_sec": talk,
        "amd": g("mcm_amd_result") or None,
    }
    if str(g("cc_queue_call") or "").lower() == "true" and g("cc_queue_id"):
        flow["queue"] = {"uuid": cut(g("cc_queue_id"), 40), "name": cut(g("cc_queue_name"), 100)}

    contact = g("sip_h_X-ContactNumber")
    out.update({
        "forward_type": "CAMPAIGN",
        "forward_value": cut(campaign_uuid, 40),
        "forward_name": cut(g("sip_h_X-CampaignName"), 25),
        "caller_id_number": cut(g("effective_caller_id_number") or g("sip_h_X-DID") or row.get("caller_id_number"), 100),
        "destination_number": cut(contact or row.get("destination_number"), 100),
        "display_caller_number": cut(contact or row.get("display_caller_number"), 100),
        "contact_name": cut(g("sip_h_X-ContactName") or row.get("contact_name"), 30),
        "extension": cut(agent, 16) if bridged else None,
        "call_flow": json.dumps(flow, separators=(",", ":")),
        # not DB columns: for the merge with the agent's leg
        "_campaign_engine": True,
        **campaign_cost(g),
    })
    return out


def campaign_cols(row):
    """The campaign-only columns this row carries a value for, appended to an
    insert or a merge. Empty for every other row, so their SQL does not change."""
    return [c for c in CAMPAIGN_COLS if row.get(c) is not None]


def campaign_merge_fields(carrier, user):
    """What the merged row of a campaign pair keeps. For an engine call the
    customer's leg (the carrier one) already carries the corrected numbers,
    the lead's name, the campaign attribution and the cost; the agent's leg
    names the person. {} when neither leg is a campaign leg."""
    out = {}
    for c in ("campaign_number_uuid", "campaign_type"):
        value = carrier.get(c) if carrier.get(c) is not None else user.get(c)
        if value is not None:
            out[c] = value
    engine = carrier if carrier.get("_campaign_engine") else (user if user.get("_campaign_engine") else None)
    if not engine:
        return out
    other = user if engine is carrier else carrier
    agent = None
    for candidate in (other.get("_agent_extension"), other.get("caller_id_number"), engine.get("extension")):
        candidate = re.sub(r"_web$|_hw$", "", str(candidate or "")).split("@")[0].strip()
        if re.match(r"^\d{2,7}$", candidate):
            agent = candidate
            break
    bridged = bool(engine.get("bridge_uuid")) or engine.get("extension") is not None
    out.update({
        "caller_id_number": engine["caller_id_number"],
        "destination_number": engine["destination_number"],
        "display_caller_number": engine["display_caller_number"],
        "contact_name": engine["contact_name"],
        "extension": cut(agent, 16) if bridged else None,
        "forward_type": engine["forward_type"],
        "forward_value": engine["forward_value"],
        "forward_name": engine["forward_name"],
        "waitsec": engine.get("waitsec"),
        "call_flow": engine["call_flow"],
    })
    if engine.get("_campaign_queued"):
        out["is_missed"] = engine["is_missed"]
    for c in ("cost", "charge"):
        if engine.get(c) is not None:
            out[c] = engine[c]
    return out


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

    # The router's target headers and the DID the call arrived on, resolved
    # once here: the missed-call rule and the row both read them.
    header_route = header_routing_fields(g)
    entry_point = g("sip_h_X-DID") if direction == "Inbound" else None

    # The report screen groups calls by display_caller_number (the other
    # party's number). Leaving it null collapses every call into one row.
    # This is the single-leg fallback, used when a pair can't be merged.
    # The carrier leg's destination carries the routing prefix the switch added
    # (channel variable dial_prefix). Take it off here, once, so every later
    # path - the single-leg row, merge_fields, the campaign merge - stores the
    # number that was dialled.
    destination_number = strip_routing_prefix(g("destination_number"), g("dial_prefix"))
    # On some switch-originated legs the dialled party lands in caller_id_number
    # instead (seen live: caller=7770116059713935). A caller ID never starts
    # with a routing prefix, so the same strip is safe there.
    caller_id_number = strip_routing_prefix(g("caller_id_number"), g("dial_prefix"))
    # "1000_web" is a registration, not a number: the person is extension 1000.
    if re.match(r"^\d{1,7}_web$", str(caller_id_number or "")):
        caller_id_number = strip_web(caller_id_number)

    display_caller_number = None
    if direction == "Inbound":
        display_caller_number = caller_id_number
    elif direction == "Outbound":
        display_caller_number = destination_number

    # A leg of a merged (three-way) call: its destination is the conference
    # name, not a number. Stored as a CONFERENCE route; the other party is the
    # leg's own number or extension. This 73-character name in a VARCHAR(16)
    # column is what stopped every tenant's call history on 15 Sep 2026.
    conference = conference_fields(destination_number, caller_id_number)
    if conference:
        display_caller_number = conference.pop("_display")

    # A call that never got an answer_stamp was not picked up.
    answered = bool(answer)
    status = call_status(answered, hangup)
    # blocked-numbers: a stopped call is BLOCKED/SPAM, not missed
    # Only the block list's own stamps. The router also writes call_blocked
    # for unknown extensions, high-risk ranges and barred international
    # calls, and those are refusals of the company's OWN dialling, not a
    # blocked caller.
    blocked = str(g("call_blocked") or "").strip().lower()
    if blocked.split("-")[0] not in ("reject", "voicemail", "spam", "blocked"):
        blocked = ""
    if blocked:
        status = "SPAM" if blocked.startswith("spam") else "BLOCKED"

    # MCM_CDR_PARK: this leg's parks (None for a call never parked), and
    # whether it is the leg a colleague dialled (*71) to pick a call up.
    park = cdr_park.park_facts(g) if cdr_park else None
    park_pickup = bool(cdr_park and cdr_park.is_pickup_leg(g))

    bridge_uuid = cut(g("bridge_uuid"), 36)
    signal_bond = cut(g("signal_bond"), 36)

    row = {
        "xml_cdr_uuid": cut(uuid, 36),
        "domain_name": cut(domain, 50),
        "accountcode": cut(g("company_uuid") or g("accountcode"), 50),
        "context": cut(g("context"), 20),
        "direction": cut(direction, 10),
        "caller_id_number": cut(caller_id_number, 100),
        "destination_number": cut(destination_number, 100),
        "extension": cut(caller_id_number, 16),
        "start_stamp": start,
        "answer_stamp": answer,
        "end_stamp": end,
        "duration": int(g("duration") or 0),
        "billsec": int(g("billsec") or 0),
        "hangup_cause": cut(hangup, 30),
        # Which keys the caller pressed in a menu. FreeSWITCH writes this on
        # every leg, using the word "none" when nothing was pressed; stored
        # verbatim because that is the convention the 8,545 rows before
        # 9 Sep 2026 already use. Dropping it blinded menu reporting.
        "digits_dialed": cut(g("digits_dialed"), 10),
        "sipcall_id": cut(g("sip_call_id") or uuid, 40),
        "is_missed": 0 if blocked else missed_flag(direction, answered, g("forward_type") or header_route.get("forward_type")),
        # save-voicemail.lua sets these on the leg that recorded a message:
        # is_voicemail=Y, vm_msgfile=msg_<uuid>.wav, vm_duration=<seconds>.
        # Without them every voicemail was ingested as an ordinary call and the
        # Voicemails tab (which filters is_voicemail) stayed empty forever.
        "is_voicemail": 1 if str(g("is_voicemail") or "").upper() == "Y" else 0,
        "recording_file": cut(g("vm_msgfile"), 50) if str(g("is_voicemail") or "").upper() == "Y" else None,
        # NOT NULL column: 0 when this leg recorded no message.
        "recording_duration": int(g("vm_duration") or 0) if str(g("is_voicemail") or "").upper() == "Y" else 0,
        # Whose mailbox this message is in. The router sets vm_target_extension
        # before it sends the caller to voicemail, and until 9 Sep 2026 nothing
        # wrote it down: `extension` on one of these rows holds the CALLER's
        # number and `destination_number` the DID, so neither says who the
        # message belongs to. Without it the voicemail list cannot show a
        # person only their own, and a desk phone's message light has no count
        # to publish. Only set on a leg that actually recorded a message; NULL
        # everywhere else means "not a voicemail", not "owner unknown".
        "vm_target_extension": (cut(g("vm_target_extension"), 16)
                                if str(g("is_voicemail") or "").upper() == "Y" else None),
        "status": cut(status, 30),
        "bridge_uuid": bridge_uuid,
        "display_caller_number": cut(display_caller_number, 100),
        "contact_name": cut(g("caller_id_name"), 30),
        "b_leg_uuid": None,
        # not DB columns - used only for leg classification / correlation
        "_sip_from_host": g("sip_from_host"),
        "_sip_to_host": g("sip_to_host"),
        # the uuid to look for a partner by: bridge_uuid only exists once a
        # call actually connects, so a call that never bridged falls back to
        # signal_bond, which is set at call setup regardless of outcome.
        # MCM_CDR_PARK: a pickup leg is never merged into a call - it used to
        # overwrite the call's row with "destination *71". A parked leg pairs
        # with the call's other ORIGINAL leg, not with whoever picked it up
        # (after a pickup its bridge_uuid names the pickup leg).
        "_correlation_uuid": (None if park_pickup else
                              ((park or {}).get("origin") if (park or {}).get("origin") != uuid else None)
                              or bridge_uuid or signal_bond),
        "_park": park,
        "_park_pickup": park_pickup,
        # MCM_ONNET_HOP_ALEG_V1 (20 Oct 2026): a call from a 695 company to a company number (its own or
        # another's) is bridged on-net through loopback/<did>/public with mcm_onnet_hop=1. FreeSWITCH
        # writes a CDR for both loopback halves: B is the callee's real inbound call (it rings, goes to
        # voicemail, ...); A is only the switch's side of the hop, reads direction "outbound" and has no
        # company_uuid, so it was filed under the callee (sip_h_X-Domain) as an OUTBOUND "public" call
        # (UCaaS 3 row 3680 next to the real inbound voicemail 3681, 19 Oct 10:57). The caller's own
        # leg is already the caller's row, so A is stored hidden, like every other fragment.
        "_onnet_hop_a_leg": (g("is_loopback") == "1" and g("loopback_leg") == "A"
                             and g("mcm_onnet_hop") == "1"),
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
        # Where the call came in (the DID dialled), varchar(16): E.164 fits.
        "caller_destination": cut(entry_point, 16),
        # The router's own statement of where it sent the call, when the leg
        # is not a queue or campaign leg (those two verdicts, spread below,
        # win). Fills the target for department / person / menu / voicemail /
        # outside-number routes that used to be stored as NULL.
        **header_route,
        # A merged call's legs: CONFERENCE beats the router header (the leg was
        # re-routed into the conference after the header was stamped).
        **conference,
        # Audio quality. Present on every row so the COLS-driven insert never
        # raises KeyError, and NULL when the leg carried no RTP.
        "mos": None,
        "quality_percentage": None,
        "jitter_ms": None,
        "packet_loss_pct": None,
        "rtp_packets": None,
        # Last, so a queue call's own verdict on missed/agent wins over
        # the general rules above.
        **queue_fields(g),
        **callback_fields(g),
        **routing_fields(g),
        **quality_fields(g),
    }
    # Campaign legs last: the attribution, the corrected numbers and the cost
    # sit on top of the general rules and the queue's verdict. {} elsewhere.
    # MCM_CDR_INTERNAL_DIR_V1: what internal_direction_leg() reads from the raw leg.
    row["_raw_direction"] = (g("direction") or "").lower() or None
    row["_xlate_target"] = g("xlate_target")
    _origination = PRESENTED_ORIGINATION_RE.search(g("last_arg") or "")
    row["_presented_cid"] = g("effective_caller_id_number") or (_origination.group(1) if _origination else None)
    row["_campaign_queued"] = str(g("cc_queue_call") or "").lower() == "true"
    row["_agent_extension"] = g("agent_extension") or g("cc_agent")
    row.update(campaign_fields(g, row))
    # MCM_CDR_CALL_ROWS_V1: an extension's own call into a queue; the B-leg of an on-net hop.
    row["_cr_onnet_b_leg"] = call_rows_onnet_b_leg(g)
    row.update(call_rows_queue_local(g, row))
    return row


COLS = ["xml_cdr_uuid", "domain_name", "accountcode", "context", "direction",
        "caller_id_number", "destination_number", "extension", "start_stamp",
        "answer_stamp", "end_stamp", "duration", "billsec", "hangup_cause",
        "sipcall_id", "is_missed", "is_voicemail", "recording_file", "recording_duration",
        "vm_target_extension",
        "status", "bridge_uuid", "display_caller_number", "contact_name", "b_leg_uuid", "caller_destination",
        "forward_type", "forward_value", "forward_name", "waitsec", "call_flow",
        "mos", "quality_percentage", "jitter_ms", "packet_loss_pct", "rtp_packets",
        "digits_dialed"]

# Fields a merge is allowed to overwrite on the already-inserted row.
MERGE_COLS = ["direction", "caller_id_number", "destination_number",
              "display_caller_number", "extension", "contact_name",
              "start_stamp", "answer_stamp", "end_stamp", "duration",
              "billsec", "hangup_cause", "status", "is_missed",
              "forward_type", "forward_value", "forward_name", "waitsec", "call_flow",
              "mos", "quality_percentage", "jitter_ms", "packet_loss_pct", "rtp_packets",
              "digits_dialed"]

# Written only when the row carries a value (campaign legs), so the SQL for
# every other row is exactly what it was.
CAMPAIGN_COLS = ["campaign_number_uuid", "campaign_type", "cost", "charge"]


def leg_role(leg):
    if leg["_sip_from_host"] in CARRIER_HOSTS or leg["_sip_to_host"] in CARRIER_HOSTS:
        return "carrier"
    return "user"


def _worse_quality(a, b):
    """The quality figures from whichever leg scored lower, kept together.

    Legs without a reading are skipped rather than treated as zero; if neither
    leg carried RTP the row keeps its NULLs."""
    keys = ("mos", "quality_percentage", "jitter_ms", "packet_loss_pct", "rtp_packets")
    scored = [leg for leg in (a, b) if leg.get("mos") is not None]
    if not scored:
        # Every MERGE_COLS key must exist on the merged row: "not measured"
        # is NULL, not a missing key (that raised KeyError on the update).
        return {k: None for k in keys}
    worst = min(scored, key=lambda leg: leg["mos"])
    return {k: worst.get(k) for k in keys}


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
        # The user leg is preferred because the carrier leg has the routing
        # prefix glued on. But when the switch ORIGINATED the call towards the
        # browser, the user leg's "destination" is the WebRTC session token
        # ("g9zhn984gj") - not a number anyone dialled, and it was being shown
        # as one. The carrier leg holds the real number; the frontend's
        # stripCarrierRoutingPrefix() already undoes the prefix on the way out.
        dialled = user["destination_number"]
        if is_conference_name(dialled) or is_conference_name(carrier["destination_number"]):
            # A merged call: the outside number is the carrier leg's own caller
            # (conference_fields put it in display_caller_number).
            dialled = carrier.get("display_caller_number") or carrier["caller_id_number"]
        elif not dialled or is_session_token(dialled):
            dialled = carrier["destination_number"] or dialled
        destination_number = dialled
        display_caller_number = dialled

    extension = (user["caller_id_number"] or "").replace("_web", "") or None
    # MCM_QUEUE_AGENT_EXTENSION_V1
    # ...unless this is a queue call. The line above takes the extension from
    # the user leg's own caller id, which is correct for a direct call and
    # wrong for a queue one: the queue bridges to the agent presenting the
    # CALLER's id, so the merged row named the caller and lost the agent.
    # Measured on 181 for 1-19 Sep, 141 of 178 answered inbound QUEUE rows
    # (11,519 of 14,679 talk seconds) had extension = caller_id_number.
    # queue_fields() already put the right value on whichever leg entered the
    # queue, and both legs carry agent_extension / cc_agent, so prefer those -
    # the same order of preference campaign_merge_fields() already uses for a
    # dialler pair. Everything that is not a queue call is untouched.
    _queued_leg = (carrier if carrier.get("forward_type") == "QUEUE"
                   else (user if user.get("forward_type") == "QUEUE" else None))
    if _queued_leg is not None:
        for _candidate in (_queued_leg.get("extension"),
                           carrier.get("_agent_extension"),
                           user.get("_agent_extension")):
            _candidate = re.sub(r"_web$|_hw$", "", str(_candidate or "")).split("@")[0].strip()
            if re.match(r"^\d{2,7}$", _candidate):
                extension = _candidate
                break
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

    status = call_status(answered, hangup_cause)
    for leg in (carrier, user):
        if leg.get("status") in ("BLOCKED", "SPAM"):
            status = leg["status"]
    duration = max(carrier["duration"] or 0, user["duration"] or 0)

    # The queue is stamped on whichever leg entered it - the carrier's leg
    # for a call from outside. Carrying it through is what stops the merge
    # from nulling out the attribution the insert just wrote.
    queued = carrier if carrier.get("forward_type") else user
    is_missed = missed_flag(direction, answered, queued.get("forward_type"))
    if queued.get("forward_type") == "QUEUE":
        is_missed = queued.get("is_missed", is_missed)
    if status in ("BLOCKED", "SPAM"):
        is_missed = 0
    billsec = max(carrier["billsec"] or 0, user["billsec"] or 0)

    return {
        "direction": cut(direction, 10),
        "caller_id_number": cut(caller_id_number, 100),
        "destination_number": cut(destination_number, 100),
        "display_caller_number": cut(display_caller_number, 100),
        # The DID the call arrived on lives on the carrier leg; keep it when
        # the pair is merged (the insert reads every COLS key by name).
        "caller_destination": carrier.get("caller_destination") or user.get("caller_destination"),
        "extension": cut(extension, 16),
        "contact_name": cut(contact_name, 30),
        "start_stamp": start_stamp,
        "answer_stamp": answer_stamp,
        "end_stamp": end_stamp,
        "duration": duration,
        "billsec": billsec,
        "hangup_cause": cut(hangup_cause, 30),
        # Menu key presses land on whichever leg was in the menu - the
        # carrier leg for a call from outside. "none" is the switch's word
        # for "nothing pressed", so a real entry on either leg beats it.
        # This key must exist: it is in MERGE_COLS and the update reads
        # every MERGE_COLS key by name.
        "digits_dialed": (next((d for d in (carrier.get("digits_dialed"),
                                            user.get("digits_dialed"))
                                if d and d.lower() != "none"), None)
                          or carrier.get("digits_dialed")
                          or user.get("digits_dialed")),
        "status": cut(status, 30),
        "is_missed": is_missed,
        "forward_type": queued.get("forward_type"),
        "forward_value": queued.get("forward_value"),
        "forward_name": queued.get("forward_name"),
        "waitsec": queued.get("waitsec"),
        "call_flow": queued.get("call_flow"),
        # A call is only as good as its worst hop, so the leg with the lower MOS
        # is the one reported - a perfect user leg does not excuse a carrier leg
        # the caller could not hear. Whichever leg is chosen supplies all five
        # figures, so jitter and loss always describe the same leg as the score.
        **_worse_quality(carrier, user),
        # Last: a campaign pair's numbers, agent, attribution and cost.
        **campaign_merge_fields(carrier, user),
    }


EXTENSION_RE = re.compile(r"^\d{2,7}$")

# A three-way merge moves every leg into a conference named "<uuidA>_<uuidB>"
# (esl-manager __createConferenceFromBridgedCalls: confId = `${callerUniqueId}_${childUniqueId}`,
# then uuid_transfer <leg> <confId> XML conference). FreeSWITCH then reports that
# name as the leg's destination_number. It is not a number anybody dialled.
_UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
CONFERENCE_NAME_RE = re.compile(rf"^{_UUID}_{_UUID}$", re.I)


def is_conference_name(value):
    return bool(CONFERENCE_NAME_RE.match(str(value or "").strip()))


def conference_fields(destination_number, caller_id_number):
    """The columns a conference leg carries instead of a dialled number. {} for
    every other leg, so nothing outside a merged call changes.

    The other party of such a leg is the leg's own caller: on the carrier leg
    that is the outside number (with the routing prefix already taken off), on
    the browser leg it is the extension. "_display" is consumed by parse()."""
    dest = str(destination_number or "").strip()
    if not is_conference_name(dest):
        return {}
    number = str(caller_id_number or "").strip()
    display = number if (number.isdigit() and len(number) >= 7) else strip_web(number)
    return {
        "forward_type": "CONFERENCE",
        "forward_value": cut(dest, 40),
        "forward_name": "Merged call",
        "call_flow": json.dumps({"conference": {"name": dest}}, separators=(",", ":")),
        "_display": display or None,
        "_conference": True,
    }

# A WebRTC session token is recognised by is_session_token() below, which is the
# single source of truth: production carries both 8 ("atod1uh9") and 10
# ("g9zhn984gj") character tokens, and it also strips carrier routing prefixes.
# A hard-coded {8} regex used to live here; is_child_leg() called it and so never
# hid the ten-character ones, which is how they reached the call list as numbers.


# Literal words the switch writes into a number field. "anonymous" is a real,
# displayable caller state and must never be mistaken for a session token.
NON_TOKEN_WORDS = {"anonymous"}


def is_session_token(value):
    """True when this is a WebRTC contact token rather than a number.

    The token is what FreeSWITCH uses as the "destination" of a leg it
    originates towards a browser endpoint. It is NOT a fixed eight characters -
    production carries both 8 ("atod1uh9") and 10 ("g9zhn984gj"), and the
    hard-coded {8} regex that used to sit above this is exactly why the ten-character ones
    reached the call list as if they were phone numbers.

    A carrier routing prefix may be glued on the front (and, on a re-processed
    leg, twice: "7770177701118po276"), so strip those first. Requiring at least
    one letter is what keeps a real phone number - always all digits - out."""
    v = str(value or "").strip().lower()
    for prefix in ("77701", "6732"):
        while v.startswith(prefix) and len(v) > len(prefix):
            v = v[len(prefix):]
    if v in NON_TOKEN_WORDS:
        return False
    return bool(re.match(r"^(?=.*[a-z])[a-z0-9]{8,10}$", v))


# The call-log report filters on a vocabulary of its own (STATUS_TYPE in the
# frontend: SUCCESS, CANCEL, NO ANSWER, VOICEMAIL, BLOCKED, SPAM...). The
# switch's raw hangup cause is not that vocabulary.
CAUSE_TO_STATUS = {"ORIGINATOR_CANCEL": "CANCEL"}

# These are internal routing failures, not outcomes a person should see in the
# call log.  A carrier may retry the same inbound attempt several times after
# one of these, so exposing merged browser legs creates a burst of duplicate
# "calls" even though the caller dialled only once.
HIDDEN_TECHNICAL_MERGED_STATUSES = {"NUMBER_CHANGED"}


def merged_call_is_visible(merged):
    return str((merged or {}).get("status") or "").upper() not in HIDDEN_TECHNICAL_MERGED_STATUSES


def call_status(answered, hangup_cause):
    """The status a person should see for a call that ended this way."""
    if answered:
        # SUCCESS, not COMPLETED: this is the value the call-log filter and the
        # screen's own label mapping already expect, and the one the 33 legacy
        # rows use. COMPLETED matched no filter and no label.
        return "SUCCESS"
    mapped = CAUSE_TO_STATUS.get(str(hangup_cause or "").upper())
    return mapped or hangup_cause or "NO_ANSWER"


# The forward_type column is an ENUM; a header value outside it would make
# the whole insert fail, so only these pass through. PERSON_DEVICE is the
# device leg of a call to a person: to the reports that is an EXTENSION.
FORWARD_TYPE_ENUM = {"IVR", "EXTENSION", "PHONE", "NUMBER", "GROUP", "DEPARTMENT", "VOICEMAIL",
                     "CAMPAIGN", "QUEUE", "HANGUP", "CONFERENCE", "MESSAGE", "VOICEMAILGROUP", "AI"}
FORWARD_TYPE_ALIAS = {"PERSON_DEVICE": "EXTENSION"}


def header_routing_fields(g):
    """The target the router stamped on the leg (sip_h_X-ForwardType /
    -Value / -Name), as the forward_* columns.

    The router has written these headers for every route it takes since the
    department/queue work, but the ingest only ever filled forward_type from
    a queue's cc_* stamps or a campaign's headers, so an inbound call that
    went to a department, a person, a menu or voicemail was stored with no
    target at all (audit 10.7 / 10.1: 156 inbound rows since 1 Sep with
    forward_type NULL; 15 of the 94 sampled carried the header). Campaign is
    left to campaign_fields(), which owns that verdict."""
    raw = str(g("sip_h_X-ForwardType") or "").strip().upper()
    kind = FORWARD_TYPE_ALIAS.get(raw, raw)
    if not kind or kind == "CAMPAIGN" or kind not in FORWARD_TYPE_ENUM:
        return {}
    out = {"forward_type": kind}
    value = g("sip_h_X-ForwardValue")
    name = g("sip_h_X-ForwardName")
    if value:
        out["forward_value"] = cut(value, 40)
    if name:
        out["forward_name"] = cut(name, 25)
    return out


def missed_flag(direction, answered, forward_type):
    """You cannot MISS a call you placed yourself.

    is_missed was set from answered-ness alone, so every outbound call the
    caller cancelled - or that the carrier rejected - was filed as a missed
    call. The frontend already refuses to render those as missed (isMissedCall()
    requires an inbound row), so the flag only ever misled whatever reads it
    directly.

    A queue keeps its own answer: an outbound call that entered a queue is a
    dialer call, and there "missed" legitimately means no agent ever came on
    the line."""
    if answered:
        return 0
    if str(direction or "") == "Outbound" and str(forward_type or "").upper() != "QUEUE":
        return 0
    return 1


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
    if not is_session_token(leg["destination_number"]):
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
    # A campaign call rings every tab the agent has open; the tabs that lose
    # (LOSE_RACE, NUMBER_CHANGED, NO_ANSWER) are the same fragment (16 Sep 2026).
    return leg["context"] in ("internal", "campaign") and not leg.get("answer_stamp")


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


def internal_receiving_leg(x, y):
    """Of two legs of one extension-to-extension call, the leg the switch opened
    towards the callee's browser - or None when x and y are not such a pair.

    split_internal_legs() cannot pair them: parse() relabels the caller's leg
    Outbound, so both legs read Outbound. Its receiving leg then landed as a
    call of its own, "1000 -> 1lazxrznin" (16 Sep 2026). The caller's leg is
    the call and already names the callee as destination_number, which is how
    the callee's own list finds it, so the receiving leg is hidden, never lost.
    """
    if leg_role(x) != "user" or leg_role(y) != "user":
        return None
    # MCM_MERGED_RECEIVING_LEG_V1 (7 Oct 2026): a caller's leg that was merged
    # into a conference reads context "conference" and the conference name as
    # its destination; its receiving leg is still a fragment of it.
    def merged(leg):
        return is_conference_name(leg["destination_number"])
    if (x["context"] != "internal" and not merged(x)) or (y["context"] != "internal" and not merged(y)):
        return None
    for recv, caller in ((x, y), (y, x)):
        if (recv["context"] == "internal"
                and is_session_token(recv["destination_number"])
                and recv.get("_parent_uuid") == caller["xml_cdr_uuid"]
                and recv["xml_cdr_uuid"] != caller["xml_cdr_uuid"]
                and (EXTENSION_RE.match(caller["destination_number"] or "") or merged(caller))):
            return recv
    return None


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
        "caller_destination": None,
        "caller_id_number": cut(caller, 100),
        "destination_number": cut(callee, 100),
        # The caller's extension, matching how the existing Local rows are keyed
        # - never the receiving leg's session token.
        "display_caller_number": cut(caller, 100),
        # Left blank on every Local row until now, which is why per-user report
        # filtering could never attribute an internal call to anybody.
        "extension": cut(caller, 16),
        "contact_name": cut(a["contact_name"] or b["contact_name"], 30),
        "start_stamp": min(starts) if starts else None,
        "answer_stamp": answer_stamp,
        "end_stamp": max(ends) if ends else None,
        "duration": max(a["duration"] or 0, b["duration"] or 0),
        "billsec": max(a["billsec"] or 0, b["billsec"] or 0),
        "hangup_cause": cut(hangup_cause, 30),
        "status": cut(call_status(answered, hangup_cause), 30),
        "is_missed": (queued.get("is_missed", 0 if answered else 1)
                      if queued.get("forward_type") == "QUEUE"
                      else (0 if answered else 1)),
        "forward_type": queued.get("forward_type"),
        "forward_value": queued.get("forward_value"),
        "forward_name": queued.get("forward_name"),
        "waitsec": queued.get("waitsec"),
        "call_flow": queued.get("call_flow"),
    }


# MCM_CDR_INTERNAL_DIR_V1 (22 Oct 2026): a call from one company extension to another is stored
# with direction "Local", not "Outbound". The caller's leg of such a call reaches us as "inbound"
# and parse() relabels it "Outbound" (local_call_flag / caller is an extension), so History filed a
# colleague call under Outgoing and the Internal tab (local-call-list, direction 'Local') never saw
# it: Sushil Company row 2904, 22 Oct 05:31, 1000 -> 7242, 60 s, stored Outbound. merge_internal_fields()
# already writes "Local", but its Inbound/Outbound pair never occurs since that relabel.
# The rule (everything else on the row stays as it was - is_missed, display number, charge):
#   the leg is the caller's own (switch direction "inbound", not a carrier host), routed by the user
#   dialplan (context "internal"), the caller (caller_id_number = extension, plain digits) is an
#   extension of the company the row is filed under, and the destination is an extension of that
#   same company (users.extension or a room phone login) - or a translated call *88<ext> / *89<ext>
#   that the switch really routed as one (xlate_target is set on the leg; a *88 that fell through
#   to the carrier has none). A merge with a carrier leg still overwrites direction from it.
INTERNAL_DIR_SUFFIX_RE = re.compile(r"_(web|p\d{1,3})$")
INTERNAL_DIR_XLATE_RE = re.compile(r"^\*8[89](\d{2,7})$")


def internal_dir_number(value):
    """An extension as dialled or registered, without the device suffix."""
    return INTERNAL_DIR_SUFFIX_RE.sub("", str(value or "").strip())


def load_company_extensions(main_db):
    """{db_name: set of extensions} - every person extension (users) and room phone login
    (sip_devices with no owner) of each company. {} on any error: then nothing is relabelled
    and the loader behaves exactly as before this change."""
    out = {}
    try:
        with main_db.cursor() as cur:
            cur.execute("select c.db_name as db_name, u.extension as ext from users u"
                        " join companies c on c.uuid = u.company_uuid"
                        " where c.db_name is not null and c.db_name <> ''"
                        " and u.extension is not null and u.extension <> ''")
            rows = list(cur.fetchall())
            cur.execute("select c.db_name as db_name, d.sip_username as ext from sip_devices d"
                        " join companies c on c.uuid = d.company_uuid"
                        " where d.user_uuid is null and c.db_name is not null and c.db_name <> ''"
                        " and d.sip_username is not null and d.sip_username <> ''")
            rows += list(cur.fetchall())
        for r in rows:
            ext = internal_dir_number(r["ext"])
            if EXTENSION_RE.match(ext):
                out.setdefault(r["db_name"], set()).add(ext)
    except Exception as exc:
        print(f"  [internal-dir] company extensions not read, nothing relabelled this run: {exc}")
        return {}
    return out


def internal_direction_leg(row, extensions):
    """True when this leg is the caller's side of a call between two extensions of one company."""
    if not extensions:
        return False
    if str(row.get("direction") or "") != "Outbound" or str(row.get("context") or "") != "internal":
        return False
    if row.get("_raw_direction") not in (None, "inbound"):
        return False  # a leg the switch opened itself: towards a browser, the translator, a carrier
    if row.get("_sip_from_host") in CARRIER_HOSTS or row.get("_sip_to_host") in CARRIER_HOSTS:
        return False
    # Plain numbers only: the screens that show a Local row to each party (phone-call-list's
    # per-viewer rewrite, the report scope, the per-person report) key on a plain extension, so a
    # "1000_web" / "2002_p1" row would be shown to its own caller as an incoming call. Such rows
    # stay "Outbound" until those fields are stored plain.
    caller = str(row.get("caller_id_number") or "").strip()
    if caller not in extensions or str(row.get("extension") or "").strip() != caller:
        return False
    dest = str(row.get("destination_number") or "").strip()
    xl = INTERNAL_DIR_XLATE_RE.match(dest)
    if xl:
        return xl.group(1) in extensions and bool(row.get("_xlate_target"))
    return dest in extensions


# MCM_CDR_INTERNAL_DIR_V1, presented caller ID (22 Oct 2026): an outside call a person placed whose
# caller leg is stored on its own - an on-net call to another 695 company's number (loopback hop, the
# far half is filed under the callee), or a call whose carrier leg never pairs - kept the caller's
# EXTENSION in caller_id_number (Sushil Company rows 2864-2874, 2906, 2907: "1000" -> 16592427181),
# so Analytics > Calls showed Number "None" and the call was credited to no company number. The
# number the far end was shown is on the leg: effective_caller_id_number, which the dialplan sets
# for every outbound call it places (the company / person / campaign / location number; X-CallerId
# is only a request it may refuse), or origination_caller_id_number in the on-net bridge string. It
# is stored as digits, as a carrier-merged row stores it ("12135103420"); `extension` keeps the
# person. Internal calls keep the extension: the dialplan presents the caller's extension to a
# colleague (effective_caller_id_number={caller_ext}). A call that was never placed (refused,
# INCOMPATIBLE_DESTINATION) has no presented number and is left as it is.
PRESENTED_CID_RE = re.compile(r"^\+?(\d{7,15})$")
PRESENTED_CALLER_RE = re.compile(r"^\d{2,7}(_web|_p\d{1,3})?$")
PRESENTED_ORIGINATION_RE = re.compile(r"origination_caller_id_number=[+ ]?(\d{7,15})")


def presented_caller_id(row):
    """The caller ID digits an outside call was placed with, when the row holds the extension instead."""
    if str(row.get("direction") or "") != "Outbound" or row.get("_raw_direction") not in (None, "inbound"):
        return None
    if row.get("_sip_from_host") in CARRIER_HOSTS or row.get("_sip_to_host") in CARRIER_HOSTS:
        return None
    caller = str(row.get("caller_id_number") or "").strip()
    if not PRESENTED_CALLER_RE.match(caller) or caller != str(row.get("extension") or "").strip():
        return None
    if not PRESENTED_CID_RE.match(str(row.get("destination_number") or "").strip()):
        return None  # an extension, a feature code, a conference: no outside number was dialled
    m = PRESENTED_CID_RE.match(str(row.get("_presented_cid") or "").strip())
    return m.group(1) if m else None


def find_leg_file(uuid):
    matches = glob.glob(os.path.join(DONE_DIR, f"*{uuid}*.cdr.xml"))
    return matches[0] if matches else None


# MCM_CDR_CALL_ROWS_V1 (24 Oct 2026) - two kinds of stored call row that told the wrong story.
#
# 1. An extension's own call into a queue (Sushil Company row 3061, 23 Oct 07:01:54: 1000 dialled
#    queue 4479 "Inbound - TopDown", Neel 7242 was rung for 15 s and never picked up, the caller
#    hung up after 35 s). The caller's leg runs the queue itself (the user dialplan hands an
#    internal call to a queue extension straight to the queue), so the switch reports it "inbound"
#    and parse() relabels it "Outbound" because the caller is an extension. queue_fields() then put
#    the agent it was RINGING in `extension`, and the queue answers at once to play hold music, so
#    billsec held the whole wait: History showed "Outgoing, Agent Neel, Talk 0:35, Answered" and no
#    queue report ever counted the abandoned call. The cc_queue_name the switch hands on for an
#    internal call is the queue's id, so the name was blank (Route "Direct").
#    Now such a leg is stored as an internal call ("Local", as every extension-to-extension call
#    is): `extension` is the agent only when one actually picked up (cc_agent_bridged), talk
#    (billsec) is only the time after that pick-up (0 and no answer time when nobody did), and the
#    queue's name is read from its record (Mongo `queues`, read only, once per queue per run).
#    Status for an unanswered one: CANCEL (the caller gave up) or NO_ANSWER (the queue sent the
#    caller on: voicemail, menu, timeout). is_missed, waitsec, forward_type/value and call_flow are
#    the queue's own verdict, as before. Calls from outside, campaign legs and transfers (context
#    "xfer") into a queue are not touched.
#
# 2. The visible row of a call between two 695 companies (loopback B-leg, mcm_onnet_hop=1) holds
#    only the seconds until FreeSWITCH bowed the loopback out and bridged the two phones directly
#    (Sushil Company row 3053: 2 s; the browser leg that carried the call, hidden row 3050: 37 s).
#    The B-leg's bridge_uuid names that browser leg, and the browser leg names the B-leg as its
#    originating leg; when both say so, the visible row takes talk, duration, answer and end time
#    from the browser leg - whichever of the two files arrives first.
CALL_ROWS_EXT_RE = re.compile(r"^\d{2,7}$")
CALL_ROWS_QUEUE_ID_RE = re.compile(r"^[0-9a-f]{24}$")
_CALL_ROWS_QUEUE_NAMES = {}
_CALL_ROWS_MONGO = {}


def call_rows_queue_name(queue_uuid):
    """A queue's name from its record (Mongo `queues`, read only), or None. Cached per run; a
    failure is remembered, so an unreachable Mongo costs one 2-second timeout per run and the
    name simply stays blank, as before this change."""
    key = str(queue_uuid or "").strip()
    if not CALL_ROWS_QUEUE_ID_RE.match(key):
        return None
    if key in _CALL_ROWS_QUEUE_NAMES:
        return _CALL_ROWS_QUEUE_NAMES[key]
    if "queues" not in _CALL_ROWS_MONGO:
        _CALL_ROWS_MONGO["queues"] = None
        try:
            from pymongo import MongoClient
            mongo_env = load_env(ENV_FILE)
            client = MongoClient(mongo_env["DB_CONNECTION_STR"], serverSelectionTimeoutMS=2000,
                                 connectTimeoutMS=2000, socketTimeoutMS=3000)
            mongo_db = (client[mongo_env["DB_NAME_MONGO"]] if mongo_env.get("DB_NAME_MONGO")
                        else client.get_default_database())
            _CALL_ROWS_MONGO["queues"] = mongo_db["queues"]
        except Exception as exc:
            print(f"  [queue-local] queue names not read, left blank: {type(exc).__name__}")
    name = None
    queues = _CALL_ROWS_MONGO["queues"]
    if queues is not None:
        try:
            from bson import ObjectId
            rec = queues.find_one({"_id": ObjectId(key)}, {"name": 1, "label": 1}) or {}
            name = str(rec.get("name") or rec.get("label") or "").strip() or None
        except Exception as exc:
            print(f"  [queue-local] queue names not read, left blank: {type(exc).__name__}")
            _CALL_ROWS_MONGO["queues"] = None
    _CALL_ROWS_QUEUE_NAMES[key] = name
    return name


def call_rows_stamp(stamp, at, then):
    """The stamp text `then - at` seconds after `stamp` ('YYYY-MM-DD HH:MM:SS'), or None."""
    try:
        import datetime
        base = datetime.datetime.strptime(str(stamp), "%Y-%m-%d %H:%M:%S")
        return (base + datetime.timedelta(seconds=int(then) - int(at))).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return None


def call_rows_queue_local(g, row):
    """{} - or the corrected fields when this leg is a company extension's own call into a queue."""
    if row.get("forward_type") != "QUEUE" or str(g("cc_queue_call") or "").lower() != "true":
        return {}
    if (g("direction") or "").lower() != "inbound" or row.get("context") != "internal":
        return {}
    if row.get("direction") != "Outbound" or g("sip_h_X-CampaignUuid"):
        return {}
    if row.get("_sip_from_host") in CARRIER_HOSTS or row.get("_sip_to_host") in CARRIER_HOSTS:
        return {}
    caller = strip_web(row.get("caller_id_number")) or ""
    if not CALL_ROWS_EXT_RE.match(caller):
        return {}
    out = {"direction": "Local", "caller_id_number": caller, "display_caller_number": caller,
           "_cr_queue_local": True}
    if not row.get("forward_name"):
        name = call_rows_queue_name(row.get("forward_value"))
        if name:
            out["forward_name"] = cut(name, 25)
    if str(g("cc_agent_bridged") or "").lower() == "true":
        # extension stays the agent queue_fields() found; talk starts when the agent picked up
        reached, ended = _epoch(g("cc_bridge_answer_epoch")), _epoch(g("end_epoch"))
        wait = str(row.get("waitsec") or "")
        talk = None
        if reached and ended >= reached:
            talk = ended - reached
        elif wait.isdigit() and int(wait) <= int(row.get("billsec") or 0):
            talk = int(row.get("billsec") or 0) - int(wait)  # the wait queue_fields() measured, taken off
        if talk is not None:
            out["billsec"] = talk
            # answered = when the agent picked up: the end of the call less the talk
            out["answer_stamp"] = call_rows_stamp(row.get("end_stamp"), talk, 0) or row.get("answer_stamp")
    else:
        out.update({"extension": None, "billsec": 0, "answer_stamp": None,
                    "status": "NO_ANSWER" if queue_exit_kind(g) else "CANCEL"})
    return out


def call_rows_onnet_b_leg(g):
    """The callee's half of an on-net hop (loopback B with the dialplan's mcm_onnet_hop mark)."""
    return g("is_loopback") == "1" and g("loopback_leg") == "B" and g("mcm_onnet_hop") == "1"


def call_rows_onnet_talk(b_leg, bridged):
    """{} - or billsec / duration / answer / end for an on-net B-leg, from the browser leg it bridged."""
    if not b_leg or not bridged or not b_leg.get("_cr_onnet_b_leg"):
        return {}
    if not b_leg.get("bridge_uuid") or b_leg.get("bridge_uuid") != bridged.get("xml_cdr_uuid"):
        return {}
    if bridged.get("_parent_uuid") != b_leg.get("xml_cdr_uuid") or not bridged.get("answer_stamp"):
        return {}
    if int(bridged.get("billsec") or 0) <= int(b_leg.get("billsec") or 0):
        return {}
    answers = sorted(str(a) for a in (b_leg.get("answer_stamp"), bridged.get("answer_stamp")) if a)
    ends = sorted(str(e) for e in (b_leg.get("end_stamp"), bridged.get("end_stamp")) if e)
    return {"billsec": int(bridged.get("billsec") or 0),
            "duration": max(int(b_leg.get("duration") or 0), int(bridged.get("duration") or 0)),
            "answer_stamp": answers[0], "end_stamp": ends[-1]}


def call_rows_onnet_parent_talk(cur, db, leg, apply_):
    """The browser leg of an on-net call arrived AFTER the visible B-leg it bridged: put its talk
    time on that row (only ever longer, only on a visible row nothing has merged into). Never raises."""
    try:
        parent = leg.get("_parent_uuid")
        if not parent or parent == leg.get("xml_cdr_uuid") or not leg.get("answer_stamp"):
            return
        path = find_leg_file(parent)
        if not path:
            return
        fix = call_rows_onnet_talk(parse(path), leg)
        if not fix:
            return
        cur.execute("select id, billsec, is_deleted, b_leg_uuid from call_history where xml_cdr_uuid = %s limit 1",
                    (parent,))
        stored = cur.fetchone()
        if (not stored or str(stored.get("is_deleted") or "N").upper() == "Y" or stored.get("b_leg_uuid")
                or int(stored.get("billsec") or 0) >= fix["billsec"]):
            return
        print(f"  [onnet-talk] {db} {parent} talk {stored.get('billsec')} -> {fix['billsec']} s"
              f" (bridged leg {leg['xml_cdr_uuid']} arrived later)")
        if apply_:
            cur.execute("update call_history set billsec = %s, duration = %s, answer_stamp = %s, end_stamp = %s"
                        " where id = %s and billsec = %s",
                        (fix["billsec"], fix["duration"], fix["answer_stamp"], fix["end_stamp"],
                         stored["id"], stored.get("billsec")))
    except Exception as exc:
        print(f"  [onnet-talk] {db} {leg.get('xml_cdr_uuid')}: B-leg not updated: {type(exc).__name__}: {exc}")


# --- 15 Sep 2026: self-heal the tenant schema before writing -----------------
# New tenant databases are created from migrations/tenant, which never carried the
# columns added to call_history by hand since September (mailbox owner, QoS). The
# first call of such a tenant fails the insert with "Unknown column", and because
# one bad file aborts the run, EVERY tenant's call history stops until somebody adds
# the column by hand. 11 databases were in that state on 15 Sep, 26 files waiting.
CALL_HISTORY_COLUMNS = [
    ("vm_target_extension", "varchar(16) NULL"),
    ("mos", "decimal(3,2) NULL"),
    ("quality_percentage", "decimal(5,2) NULL"),
    ("jitter_ms", "decimal(8,2) NULL"),
    ("packet_loss_pct", "decimal(5,2) NULL"),
    ("rtp_packets", "int unsigned NULL"),
]
_columns_checked = set()


def ensure_call_history_columns(conn, db):
    """Add any column the insert needs that this tenant's call_history lacks. Once per run per db."""
    if db in _columns_checked:
        return
    _columns_checked.add(db)
    try:
        with conn.cursor() as cur:
            cur.execute("select column_name as column_name from information_schema.columns "
                        "where table_schema = %s and table_name = 'call_history'", (db,))
            have = {str(r["column_name"]).lower() for r in cur.fetchall()}
            if not have:
                return
            for col, ddl in CALL_HISTORY_COLUMNS:
                if col not in have:
                    cur.execute(f"alter table `{db}`.`call_history` add column `{col}` {ddl}")
                    print(f"  [{db}] added call_history.{col}")
    except Exception as e:  # never fatal: the insert will say what is wrong
        print(f"  [{db}] could not check call_history columns: {e}")


# --- 15 Sep 2026: never send a value wider than the column ---------------------
# The fixed sizes in cut() describe the older tenants. 39 tenant databases created
# since 12 Sep have caller_id_number / display_caller_number VARCHAR(16) and
# hangup_cause VARCHAR(20) (the base tenant migration), so a value the old sizes
# allowed raised 1406 "Data too long" there. The widths are read once per DB per run.
_column_widths = {}


def column_widths(conn, db):
    """{column: character_maximum_length} for this tenant's call_history."""
    if db in _column_widths:
        return _column_widths[db]
    widths = {}
    try:
        with conn.cursor() as cur:
            cur.execute("select column_name as column_name, character_maximum_length as n "
                        "from information_schema.columns where table_schema = %s "
                        "and table_name = 'call_history' and character_maximum_length is not null", (db,))
            for r in cur.fetchall():
                widths[str(r["column_name"]).lower()] = int(r["n"])
    except Exception as exc:  # never fatal: the insert will say what is wrong
        print(f"  [{db}] could not read column widths: {exc}")
    _column_widths[db] = widths
    return widths


def fit_to_columns(values, widths, db, uuid):
    """Cut every text value to the real width of its column, saying so."""
    out = {}
    for col, v in values.items():
        n = widths.get(col)
        if n and isinstance(v, str) and len(v) > n:
            print(f"  [{db}] {uuid}: {col} cut from {len(v)} to {n} chars: {v[:40]}...")
            v = v[:n]
        out[col] = v
    return out


# --- 15 Sep 2026: poison files ------------------------------------------------------
# One file the database refused (1406 on a 73-character conference name) raised out
# of main(), the unit failed, and every tenant's call history stopped for the whole
# morning. A refused file is now set aside and the run goes on.
def _read_retries():
    try:
        with open(RETRY_FILE) as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def note_failure(path):
    """Count one failed attempt for this file; returns the count so far."""
    data = _read_retries()
    # forget files that are no longer waiting (processed, skipped, or quarantined)
    waiting = {os.path.basename(p) for p in glob.glob(os.path.join(CDR_DIR, "*.cdr.xml"))}
    data = {k: v for k, v in data.items() if k in waiting}
    key = os.path.basename(path)
    data[key] = int(data.get(key, 0)) + 1
    try:
        with open(RETRY_FILE, "w") as fh:
            json.dump(data, fh)
    except Exception:
        pass
    return data[key]


def quarantine(path, reason, apply_):
    """Move one file to poison/ with a line in poison.log. Nothing is deleted."""
    name = os.path.basename(path)
    print(f"  POISON {name}: {reason}")
    if not apply_:
        return
    os.makedirs(POISON_DIR, exist_ok=True)
    shutil.move(path, os.path.join(POISON_DIR, name))
    try:
        import datetime
        with open(os.path.join(POISON_DIR, "poison.log"), "a") as fh:
            fh.write(f"{datetime.datetime.utcnow().isoformat()}Z {name} {reason}\n")
    except Exception:
        pass


def main():
    apply_ = "--apply" in sys.argv
    limit = None
    if "--limit" in sys.argv:
        limit = int(sys.argv[sys.argv.index("--limit") + 1])

    env = load_env(ENV_FILE)
    main_db = connect(env)
    load_routing_prefixes(main_db)

    with main_db.cursor() as cur:
        cur.execute("select uuid, db_name from companies where db_name is not null and db_name <> ''")
        by_uuid = {r["uuid"]: r["db_name"] for r in cur.fetchall()}
    company_extensions = load_company_extensions(main_db)  # MCM_CDR_INTERNAL_DIR_V1

    files = sorted(glob.glob(os.path.join(CDR_DIR, "*.cdr.xml")))
    if limit:
        files = files[:limit]

    stats = {"inserted": 0, "merged": 0, "internal": 0, "child_legs": 0, "already": 0, "no_tenant": 0, "bad": 0,
             "poison": 0, "failed": 0}
    conns = {}
    park_pending = []  # MCM_CDR_PARK: (db, leg uuid, facts) to put on the call's row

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
            if apply_:
                ensure_call_history_columns(conns[db], db)
        conn = conns[db]

        widths = column_widths(conn, db)

        # MCM_CDR_PARK: write the parks of a parked leg; name who picked a call
        # up when the pickup leg arrives. Never fatal: the call itself must be
        # recorded whether or not its park can be.
        if cdr_park and apply_ and (row.get("_park") or row.get("_park_pickup")):
            try:
                if row.get("_park"):
                    cdr_park.record(conn, db, row["xml_cdr_uuid"], row["_park"],
                                    lambda leg: cdr_park.extension_of(cdr_park.find_cdr(leg, CDR_DIR, DONE_DIR)))
                    park_pending.append((db, row["xml_cdr_uuid"], row["_park"]))
                else:
                    cdr_park.name_picker(conn, db, row["xml_cdr_uuid"], cdr_park.extension_of(path))
            except Exception as exc:
                print(f"  park not recorded for {os.path.basename(path)}: {type(exc).__name__}: {exc}")
        try:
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
                hide_receiving = False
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
                        merged = fit_to_columns(merge_fields(carrier, user), widths, db, row["xml_cdr_uuid"])
                        merge_cols = MERGE_COLS + campaign_cols(merged)
                        if apply_:
                            set_clause = ", ".join(f"`{c}` = %s" for c in merge_cols)
                            # MCM_UNHIDE_MERGED_CALL_V2: the stored row may be a
                            # browser/ring child that arrived first and was intentionally
                            # hidden.  It is now the canonical merged call, so make it
                            # visible.  Without this, real missed inbound calls remained
                            # is_deleted='Y' forever and never appeared in Phone > Calls.
                            visible = merged_call_is_visible(merged)
                            cur.execute(
                                f"update call_history set {set_clause}, `b_leg_uuid` = %s, `is_deleted` = %s where xml_cdr_uuid = %s",
                                [merged[c] for c in merge_cols]
                                + [row["xml_cdr_uuid"], "N" if visible else "Y", row["_correlation_uuid"]],
                            )
                            os.makedirs(DONE_DIR, exist_ok=True)
                            shutil.move(path, os.path.join(DONE_DIR, os.path.basename(path)))
                            if visible:
                                push_call_update(db, partner_row["id"],
                                                  {**merged, "xml_cdr_uuid": row["_correlation_uuid"],
                                                   "b_leg_uuid": row["xml_cdr_uuid"]})
                                # MCM_MISSED_ALERT_V1: the merge may be what first says
                                # "a person missed this"; the stored row is the before.
                                missed_call_alert(env, partner_row,
                                                  {**partner_row, **merged, "xml_cdr_uuid": row["_correlation_uuid"]})
                        stats["merged"] += 1
                        continue

                    internal = split_internal_legs(row, partner_raw)
                    if internal:
                        merged = fit_to_columns(merge_internal_fields(*internal), widths, db, row["xml_cdr_uuid"])
                        if apply_:
                            set_clause = ", ".join(f"`{c}` = %s" for c in MERGE_COLS)
                            # A receiving/ring leg can also be the row that
                            # arrived first for an internal pair.  Once merged it is the
                            # canonical local call and must no longer remain hidden.
                            visible = merged_call_is_visible(merged)
                            cur.execute(
                                f"update call_history set {set_clause}, `b_leg_uuid` = %s, `is_deleted` = %s where xml_cdr_uuid = %s",
                                [merged[c] for c in MERGE_COLS]
                                + [row["xml_cdr_uuid"], "N" if visible else "Y", row["_correlation_uuid"]],
                            )
                            os.makedirs(DONE_DIR, exist_ok=True)
                            shutil.move(path, os.path.join(DONE_DIR, os.path.basename(path)))
                            if visible:
                                push_call_update(db, partner_row["id"],
                                                  {**merged, "xml_cdr_uuid": row["_correlation_uuid"],
                                                   "b_leg_uuid": row["xml_cdr_uuid"]})
                                # MCM_MISSED_ALERT_LOCAL_V1: the merge is what says a
                                # colleague's call went unanswered; the stored row is the before.
                                missed_call_alert(env, partner_row,
                                                  {**partner_row, **merged, "xml_cdr_uuid": row["_correlation_uuid"]})
                        stats["internal"] += 1
                        continue

                    receiving = internal_receiving_leg(row, partner_raw)
                    if receiving is row:
                        hide_receiving = True
                    elif receiving is partner_raw:
                        if str(partner_row.get("is_deleted") or "N").upper() != "Y":
                            if apply_:
                                cur.execute("update call_history set is_deleted = 'Y' where xml_cdr_uuid = %s",
                                            (partner_row["xml_cdr_uuid"],))
                            stats["child_legs"] += 1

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
                child = is_child_leg(row) or hide_receiving or bool(row.get("_park_pickup"))
                if row.get("_onnet_hop_a_leg"):  # MCM_ONNET_HOP_ALEG_V1
                    child = True
                    print(f"  [onnet-hop] {db} {row['xml_cdr_uuid']} loopback A-leg stored hidden")
                if child:
                    row = {**row, "is_deleted": "Y"}
                    stats["child_legs"] += 1

                # MCM_CDR_CALL_ROWS_V1
                if row.get("_cr_queue_local"):
                    print(f"  [queue-local] {db} {row['xml_cdr_uuid']} {row.get('caller_id_number')} -> "
                          f"{row.get('destination_number')} stored as Local, queue "
                          f"{row.get('forward_name') or row.get('forward_value')}, agent "
                          f"{row.get('extension') or 'none (nobody picked up)'}, talk {row.get('billsec')} s")
                onnet_talk = call_rows_onnet_talk(row, partner_raw)
                if onnet_talk:
                    print(f"  [onnet-talk] {db} {row['xml_cdr_uuid']} talk {row.get('billsec')} -> "
                          f"{onnet_talk['billsec']} s (bridged leg {partner_raw['xml_cdr_uuid']})")
                    row = {**row, **onnet_talk}
                if child:
                    call_rows_onnet_parent_talk(cur, db, row, apply_)

                if internal_direction_leg(row, company_extensions.get(db)):  # MCM_CDR_INTERNAL_DIR_V1
                    row = {**row, "direction": "Local"}
                    print(f"  [internal-dir] {db} {row['xml_cdr_uuid']} "
                          f"{row.get('caller_id_number')} -> {row.get('destination_number')} stored as Local")
                presented = presented_caller_id(row)  # MCM_CDR_INTERNAL_DIR_V1 presented caller ID
                if presented:
                    print(f"  [presented-cid] {db} {row['xml_cdr_uuid']} caller {row.get('caller_id_number')} "
                          f"-> {presented} (extension {row.get('extension')} kept)")
                    row = {**row, "caller_id_number": presented}
                row = fit_to_columns(row, widths, db, row["xml_cdr_uuid"])
                if apply_:
                    insert_cols = COLS + (["is_deleted"] if child else []) + campaign_cols(row)
                    cols = ", ".join(f"`{c}`" for c in insert_cols)
                    marks = ", ".join(["%s"] * len(insert_cols))
                    cur.execute(f"insert into call_history ({cols}) values ({marks})",
                                [row[c] for c in insert_cols])
                    os.makedirs(DONE_DIR, exist_ok=True)
                    shutil.move(path, os.path.join(DONE_DIR, os.path.basename(path)))
                    push_call_update(db, cur.lastrowid, row)
                    # MCM_MISSED_ALERT_V1: a fresh row that already says "a person
                    # missed this" (a hidden child leg carries is_deleted and is not).
                    missed_call_alert(env, None, row)
                stats["inserted"] += 1
        except pymysql.err.DataError as exc:
            # The database refused the row (1406 Data too long, 1265/1366 bad value).
            # Retrying would refuse it again every 10 seconds forever: set it aside.
            quarantine(path, f"DataError {exc}", apply_)
            stats["poison"] += 1
            continue
        except Exception as exc:
            name = os.path.basename(path)
            attempts = note_failure(path) if apply_ else 1
            print(f"  failed {name} (attempt {attempts} of {MAX_RETRIES}): {type(exc).__name__}: {exc}")
            if attempts >= MAX_RETRIES:
                quarantine(path, f"{type(exc).__name__}: {exc}", apply_)
                stats["poison"] += 1
            else:
                stats["failed"] += 1
            # a broken connection must not take every later file down with it
            try:
                conn.close()
            except Exception:
                pass
            conns.pop(db, None)
            continue

    # MCM_CDR_PARK: the call rows exist now; put each park summary on its row.
    for park_db, park_leg, park_facts_ in park_pending:
        try:
            if park_db not in conns:
                conns[park_db] = connect(env, park_db)
            cdr_park.stamp_call_row(conns[park_db], park_db, park_leg, park_facts_)
        except Exception as exc:
            print(f"  [{park_db}] park summary not written for {park_leg}: {type(exc).__name__}: {exc}")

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
    print(f"  quarantined:       {stats['poison']}")
    print(f"  failed (retry):    {stats['failed']}")
    if not apply_:
        print("  DRY RUN - nothing written, no files moved")


if __name__ == "__main__":
    main()
