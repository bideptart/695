#!/usr/bin/env python3
"""Queue agent service - answers the one question a waiting caller depends on:
who should this call ring right now?

When somebody calls a queue, the switch answers, plays hold music, and asks a
service on this port which phone to ring. It asks again every couple of seconds
until somebody picks up or the caller gives up. Nothing was ever listening, so
every queued call waited out its timeout and rang nobody. This is that service.

It reads the queue records the product actually writes: when an admin edits a
queue on the website, that is saved to MongoDB, and this reads the same place.
There is no copy, no sync and no second version of the truth to drift.

It sits directly on the call path, so the rules it lives by are:

  * It never fails loudly. Every answer is a well-formed one, even when the
    database is unreachable - a caller hears hold music and keeps waiting,
    instead of the call dropping.
  * "Nobody is free" is a normal answer, not an error. The switch expects an
    empty list and handles it by holding the caller.
  * It answers fast. A person is on the line while this runs, so every query is
    small and indexed, every database call has a hard time limit, and repeated
    questions inside a few seconds are answered from memory.
"""

import datetime
import json
import os
import random
import re
import socket
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

# Imported the forgiving way on purpose, and for two reasons. The rules in this
# file can then be tested on any machine, with no database driver installed. And
# on a machine where the driver is missing the service still starts and still
# answers - a caller waits on hold instead of the line going dead.
try:
    from pymongo import MongoClient
except ImportError:  # pragma: no cover - exercised only where the driver is absent
    MongoClient = None
try:
    from bson import ObjectId
except ImportError:  # pragma: no cover
    ObjectId = None


LISTEN_ADDR = os.environ.get("HTTP_LISTEN_ADDR", "127.0.0.1:9006")
# The switch and the event manager both ask for "localhost". On this box that can
# resolve to either the IPv4 or the IPv6 loopback, and a caller that picks the one
# we are not listening on is simply refused. Answering on both removes that coin toss.
LISTEN_HOST6 = os.environ.get("HTTP_LISTEN_HOST6", "::1")

MONGODB_URI = os.environ.get("MONGODB_URI", "")
MONGODB_DATABASE = os.environ.get("MONGODB_DATABASE", "mycountrymobile_db")
BASE_DOMAIN = os.environ.get("BASE_DOMAIN", "mycountrymobile.com")
LOG_LEVEL = os.environ.get("LOG_LEVEL", "info")

# Hard limits on every database call. The switch has no time limit of its own on
# the request it makes here, so a database that stops answering would otherwise
# hold a real caller on a silent line. These caps are what make that impossible.
DB_TIMEOUT_MS = int(os.environ.get("DB_TIMEOUT_MS", "2000"))
DB_POOL_MAX = int(os.environ.get("DB_POOL_MAX", "8"))

# How long an answer may be reused. Several callers waiting in the same queue ask
# the same question every couple of seconds; answering them from one lookup keeps
# the database quiet without anyone noticing a stale answer.
AGENT_CACHE_SECONDS = float(os.environ.get("AGENT_CACHE_SECONDS", "2"))

# A queue can be set up so the first group of people are tried first and a wider
# group is added if nobody picks up. How long each of those rounds lasts is not
# recorded anywhere in this platform, so it is one setting here for every queue.
ACD_STEP_SECONDS = float(os.environ.get("ACD_STEP_SECONDS", "15"))

# How long we remember what we already tried for one caller. Long enough to cover
# the longest queue wait, short enough that memory cannot creep up over days.
CALL_MEMORY_SECONDS = float(os.environ.get("CALL_MEMORY_SECONDS", "3600"))
CALL_MEMORY_MAX = int(os.environ.get("CALL_MEMORY_MAX", "5000"))

# Somebody who has missed their limit of calls stops being offered new ones. That
# count is only trusted while it is recent - an old count left behind by a restart
# or a bad day must not lock somebody out of their queue for good.
NO_ANSWER_WINDOW_SECONDS = float(os.environ.get("NO_ANSWER_WINDOW_SECONDS", "3600"))

# Optional. Left empty, the service trusts anything that can reach it - which is
# only this machine, because it listens on the loopback address alone. The switch
# and the event manager send different tokens, so anything set here must list both.
AUTH_TOKENS = [t.strip() for t in os.environ.get("AUTH_TOKENS", "").split(",") if t.strip()]

QUEUES = "queues"
AGENTS = "agents"
TIERS = "tiers"
# B7 13 Sep: an agent held for a campaign call is not free for anybody else
# Agents held for a campaign call that has been placed and not yet answered.
# Written by the dialer engine (campaign-api) and only read here. One document
# per person, keyed by their queue login, carrying the queue the hold belongs
# to and the second it lapses.
RESERVATIONS = "agent_reservations"
# How long a read of the holds may be reused. Very short on purpose: this is
# the race the hold exists to close, and a stale answer would reopen it. The
# cost of a miss is asymmetric - a person released a fraction of a second late
# is nothing, a person offered a call a fraction of a second early is an
# abandoned call - so this only exists to bound a burst of pollers.
RESERVATION_CACHE_SECONDS = float(os.environ.get("RESERVATION_CACHE_SECONDS", "0.5"))


def log(level, msg, **kwargs):
    if level == "debug" and LOG_LEVEL != "debug":
        return
    ts = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    entry = {"level": level, "@timestamp": ts, "msg": msg}
    entry.update(kwargs)
    print(json.dumps(entry, default=str), flush=True)


# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------

_client = None
_client_lock = threading.Lock()


def get_database():
    """One shared connection to the queue records.

    The driver keeps its own set of connections and shares them safely between
    requests, so several waiting callers are served side by side rather than
    queueing behind each other.
    """
    global _client
    if MongoClient is None:
        raise RuntimeError("the MongoDB driver (python3-pymongo) is not installed")
    if not MONGODB_URI:
        raise RuntimeError("MONGODB_URI is not set")
    client = _client
    if client is None:
        with _client_lock:
            if _client is None:
                _client = MongoClient(
                    MONGODB_URI,
                    # Every one of these is a hard stop. Together they mean no
                    # request to this service can hang, whatever the database does.
                    serverSelectionTimeoutMS=DB_TIMEOUT_MS,
                    connectTimeoutMS=DB_TIMEOUT_MS,
                    socketTimeoutMS=DB_TIMEOUT_MS,
                    maxPoolSize=DB_POOL_MAX,
                    retryReads=True,
                    appname="queue-agent-service",
                )
            client = _client
    return client[MONGODB_DATABASE]


def find_docs(collection, query, projection=None, limit=0, sort=None):
    cursor = get_database()[collection].find(query, projection)
    if sort:
        cursor = cursor.sort(sort)
    if limit:
        cursor = cursor.limit(limit)
    return list(cursor)


def find_one_doc(collection, query, projection=None):
    return get_database()[collection].find_one(query, projection)


def update_doc(collection, query, changes):
    result = get_database()[collection].update_one(query, changes)
    return bool(getattr(result, "matched_count", 0))


def reference_values(key, oid=None):
    """Every form one reference can take.

    A queue is pointed at by its own record reference. That reference is stored
    as a database id, but arrives from the switch as plain text, and older
    records elsewhere hold it as text too. Looking for both costs nothing and
    means a queue is never missed on a technicality.
    """
    key = (key or "").strip()
    if not key:
        return []
    values = [key]
    factory = oid if oid is not None else ObjectId
    if factory is not None and re.fullmatch(r'[0-9a-fA-F]{24}', key):
        try:
            values.insert(0, factory(key))
        except Exception:
            pass
    return values


AGENT_FIELDS = {
    "_id": 0, "queue_uuid": 1, "name": 1, "contact": 1, "user_detail": 1, "type": 1,
    "status": 1, "state": 1, "max_no_answer": 1, "wrap_up_time": 1,
    "last_bridge_start": 1, "last_bridge_end": 1, "last_offered_call": 1,
    "last_status_change": 1, "no_answer_count": 1, "calls_answered": 1,
    "talk_time": 1, "ready_time": 1,
    # The wrap-up rule snapshotted at wrap-up start, and the person's own
    # "I am done" / "I want wrap-up" stamps (patch_wrapup_modes.py).
    "wrap_mode": 1, "wrapup_ended_at": 1, "wrapup_requested_at": 1,
    # Set by campaign-api when the person is suspended or removed; never ring them.
    "suspended_member": 1,
    # The browser tab that joined a server-dialled campaign (its SIP contact
    # identity), written by campaign-api; the switch rings that tab only.
    "ring_contact": 1,
}

QUEUE_FIELDS = {
    "_id": 1, "name": 1, "extension": 1, "domain": 1, "type": 1,
    "settings": 1, "wrap_seconds": 1, "max_wait_time": 1, "members": 1,
}

LAST_AGENTS = "queue_last_agents"

# In-queue callbacks: a caller who asked to be called back keeps their place
# here (in the database, so a restart loses nobody) and is rung out when their
# turn comes. See patch_queue_callbacks.py for the whole design.
QUEUE_CALLBACKS = "queue_callbacks"
CALLBACK_OPEN_STATUSES = ("pending", "dialing", "answered")
CALLBACK_SCAN_SECONDS = float(os.environ.get("CALLBACK_SCAN_SECONDS", "3"))
# How long a return call may ring, be answered and press 1 before the attempt
# counts as missed. Longer than the 45 s the originate itself allows.
CALLBACK_ATTEMPT_SECONDS = float(os.environ.get("CALLBACK_ATTEMPT_SECONDS", "90"))
# A customer who pressed 1 and then left the queue before an agent came on.
CALLBACK_ANSWERED_GRACE_SECONDS = float(os.environ.get("CALLBACK_ANSWERED_GRACE_SECONDS", "30"))
CALLBACK_CACHE_SECONDS = float(os.environ.get("CALLBACK_CACHE_SECONDS", "2"))
CALLBACK_DEFAULTS = {"max_attempts": 3, "retry_after_minutes": 15, "expires_after_hours": 24}
# The event bus esl-manager listens on for originate requests, and the
# campaign type that tells the dialplan this is a queue callback, not a campaign.
NATS_HOST = os.environ.get("NATS_HOST", "127.0.0.1")
NATS_PORT = int(os.environ.get("NATS_PORT", "4222") or 4222)
CALLBACK_ORIGINATE_SUBJECT = os.environ.get("CALLBACK_ORIGINATE_SUBJECT", "campaign-system-events-response")
CALLBACK_CAMPAIGN_TYPE = "QUEUE_CALLBACK"
# CALLBACK_DISPATCH=0 keeps the ledger and the position counting but never
# places a call - the safe first step when installing this.
CALLBACK_DISPATCH = os.environ.get("CALLBACK_DISPATCH", "1").strip().lower() not in ("0", "false", "no", "off")


def load_queue(queue_key):
    """The queue's own record. Used for the settings the switch does not send:
    how long somebody spends writing up notes, and the ring order to fall back on."""
    ident, domain = split_agent_name(queue_key)
    values = reference_values(queue_key)
    if not values:
        return None
    try:
        row = find_one_doc(QUEUES, {"_id": {"$in": values}}, QUEUE_FIELDS)
        if row:
            return row
        # Not a record reference, so it is being called by its extension. The
        # company's domain is part of the lookup because two companies can each
        # have a queue on the same extension number.
        query = {"extension": ident}
        if domain:
            query["domain"] = domain
        return find_one_doc(QUEUES, query, QUEUE_FIELDS)
    except Exception as e:
        log("error", "queue lookup failed", queue=queue_key, error=str(e))
        return None


def load_tiers(queue_idents):
    """Who is in this queue and in what order.

    Returns a lookup of person to their round and position. Empty means everybody
    in the queue is treated as equal, which is how a simple queue behaves.
    """
    if not queue_idents:
        return {}
    try:
        rows = find_docs(
            TIERS,
            {"queue": {"$in": list(queue_idents)}},
            {"_id": 0, "agent": 1, "level": 1, "position": 1, "state": 1},
        )
    except Exception as e:
        log("error", "tier lookup failed", queues=list(queue_idents), error=str(e))
        return {}
    tiers = {}
    for row in rows:
        name = (row.get("agent") or "").strip()
        if name:
            tiers[name] = {
                "level": _as_int(row.get("level")),
                "position": _as_int(row.get("position")),
                "state": (row.get("state") or "").strip(),
            }
    return tiers


def load_agents(queue_id=None, names=None):
    """The people attached to a queue, with the counters that decide who is next."""
    try:
        if queue_id is not None:
            values = reference_values(queue_id) if isinstance(queue_id, str) else [queue_id]
            if not values:
                return []
            return find_docs(AGENTS, {"queue_uuid": {"$in": values}}, AGENT_FIELDS)
        if names:
            return find_docs(AGENTS, {"name": {"$in": list(names)}}, AGENT_FIELDS)
        return []
    except Exception as e:
        log("error", "agent lookup failed", queue=queue_id, error=str(e))
        return []


def load_agent_by_name(name):
    try:
        return find_one_doc(AGENTS, {"name": name}, AGENT_FIELDS)
    except Exception as e:
        log("error", "agent by name lookup failed", agent=name, error=str(e))
        return None


STATUS_HISTORY = "agent_status_history"
STATUS_HISTORY_DAYS = 90
_history_index_ready = False


def _ensure_history_index():
    """A TTL index, created once, so old rows drop out on their own."""
    global _history_index_ready
    if _history_index_ready:
        return
    try:
        get_database()[STATUS_HISTORY].create_index(
            "at", expireAfterSeconds=STATUS_HISTORY_DAYS * 24 * 60 * 60)
        _history_index_ready = True
    except Exception as e:
        # Worth one line, but never worth failing a status change over.
        log("warn", "status history index not created", error=str(e))


def record_status_change(name, queue_id, previous, status, state, when,
                         reason="", reason_id="", source="system", by_user_uuid="", user_uuid=""):
    """Append one row saying who moved to which status, and from when.

    Read forward, consecutive rows for the same person give the length of every
    status they were in - which is the only way to answer how long somebody was
    on duty, and so the only way to work out occupancy.
    """
    _ensure_history_index()
    extension, _, domain = str(name or "").partition("@")
    row = {
        "agent": name,
        "extension": extension,
        "domain": domain,
        "queue_uuid": str(queue_id or ""),
        "status": status,
        "previous_status": (previous or {}).get("status") or "",
        "state": state or (previous or {}).get("state") or "",
        "at": datetime.datetime.fromtimestamp(when, datetime.timezone.utc),
        "at_epoch": int(when),
        "reason": reason or "",
        "reason_id": reason_id or "",
        "source": source or "system",
        "by_user_uuid": by_user_uuid or "",
        "user_uuid": user_uuid or "",
        "ended_at": None,
    }
    try:
        history = get_database()[STATUS_HISTORY]
        # Close the person's previous open row so a day reads as durations.
        latest = history.find_one({"agent": name, "ended_at": None}, sort=[("at", -1)], projection={"_id": 1})
        if latest:
            history.update_one({"_id": latest["_id"]}, {"$set": {"ended_at": row["at"]}})
        history.insert_one(row)
    except Exception as e:
        log("error", "status history not recorded", agent=name, error=str(e))


def update_agent(name, queue_id, assignments, increments=None, history=None):
    """Record what just happened to somebody, without ever interrupting a call.

    Everything here is bookkeeping. If it fails, the worst outcome is that the
    next routing decision is made on slightly older figures, so a failure is
    logged and swallowed rather than passed back to whoever reported it.
    """
    if not name:
        return False
    changes = {}
    if assignments:
        changes["$set"] = assignments
    if increments:
        changes["$inc"] = increments
    if not changes:
        return False
    query = {"name": name}
    if queue_id:
        values = reference_values(queue_id)
        if values:
            query["queue_uuid"] = {"$in": values}
    # Only a status change needs the old value, and only a status change is
    # worth a history row - call-start and call-end carry no status, so the
    # busiest paths do not pay for this read at all.
    status = (assignments or {}).get("status")
    previous = None
    if status:
        try:
            previous = find_one_doc(AGENTS, query,
                                    {"status": 1, "state": 1, "last_status_change": 1})
        except Exception as e:
            log("warn", "previous status not read", agent=name, error=str(e))

    try:
        recorded = update_doc(AGENTS, query, changes)
    except Exception as e:
        log("error", "agent update failed", agent=name, error=str(e))
        return False

    if recorded and status and (previous or {}).get("status") != status:
        meta = history or {}
        record_status_change(name, queue_id, previous, status,
                             (assignments or {}).get("state"),
                             (assignments or {}).get("last_status_change") or time.time(),
                             reason=meta.get("reason", ""), reason_id=meta.get("reason_id", ""),
                             source=meta.get("source", "system"), by_user_uuid=meta.get("by_user_uuid", ""),
                             user_uuid=meta.get("user_uuid", ""))
    return recorded


# ---------------------------------------------------------------------------
# Reading what the database holds about one person
# ---------------------------------------------------------------------------

AVAILABLE_STATUSES = ("available", "available (on demand)", "available on demand")
BREAK_STATUSES = ("on break", "onbreak", "break")
LOGGED_OUT_STATUSES = ("logged out", "loggedout", "logged off")
ON_CALL_STATUSES = ("on queue call", "in a queue call", "on call")
ON_CALL_STATES = ("in a queue call", "receiving", "busy", "on a call", "on-a-call")

# The states that mean "this phone is ringing right now" rather than "this
# person is on a call". They are written by a browser at the start of a ring
# and are only ever cleared by that same browser, so an interrupted ring - a
# closed tab, a refresh, a dropped connection, or simply a ring that ended as
# NO_USER_RESPONSE and was never reported - leaves one behind for good.
RINGING_STATES = ("receiving",)

# How long a ringing state is believed. A ring cannot outlast the queue that
# started it; past this it is leftover and must not keep somebody out of their
# own queue.
RING_STATE_MAX_SECONDS = float(os.environ.get("RING_STATE_MAX_SECONDS", "90"))

AVAILABLE = "available"
BUSY = "busy"
ON_A_CALL = "on-a-call"
WRAPPING_UP = "wrapping-up"
OFF_DUTY = "off-duty"
# Their browser dropped; status kept, not rung until they are back or the
# grace window signs them out (campaign-api stamps and clears the field).
DISCONNECTED = "disconnected"
# Their phone is ringing for a call in some queue right now (the queue script
# says so before every ring); no other queue offers them a call until it ends.
OFFERED = "offered"
# B7 13 Sep: an agent held for a campaign call is not free for anybody else
# Held for a campaign call that has been placed and is on its way to them. They
# are available - that is the whole point, the dialer picked them BECAUSE they
# were free - but they are spoken for, and nothing else may take them.
RESERVED = "reserved"

# How much longer than the ring itself a noted ring is believed. The ring
# always ends with a report (Waiting, on-call, no-answer...); the grace only
# covers a report that was lost.
RING_LEDGER_GRACE_SECONDS = float(os.environ.get("RING_LEDGER_GRACE_SECONDS", "5"))
RING_LEDGER_MAX_SECONDS = float(os.environ.get("RING_LEDGER_MAX_SECONDS", "120"))

_ringing = {}
_ringing_lock = threading.Lock()


def note_ring_started(name, queue_id, call_uuid, ring_seconds, now=None):
    """A ring for `name` is starting: remember it until it is reported over."""
    now = now if now is not None else time.time()
    if not name:
        return None
    try:
        seconds = float(ring_seconds or 0)
    except (TypeError, ValueError):
        seconds = 0.0
    if seconds <= 0:
        seconds = RING_STATE_MAX_SECONDS
    seconds = min(seconds + RING_LEDGER_GRACE_SECONDS, RING_LEDGER_MAX_SECONDS)
    entry = {"queue": str(queue_id or ""), "call_uuid": str(call_uuid or ""),
             "since": now, "until": now + seconds}
    with _ringing_lock:
        for key in [k for k, v in _ringing.items() if v.get("until", 0) <= now]:
            _ringing.pop(key, None)
        _ringing[name] = entry
    return entry


def note_ring_ended(name, now=None):
    """Whatever was noted for `name` is over (they answered, missed it, or the
    caller left)."""
    with _ringing_lock:
        return _ringing.pop(name, None) is not None


def being_offered(name, now=None):
    """The ring noted for `name`, or None when there is none or it has expired."""
    now = now if now is not None else time.time()
    if not name:
        return None
    with _ringing_lock:
        entry = _ringing.get(name)
        if entry is None:
            return None
        if entry.get("until", 0) <= now:
            _ringing.pop(name, None)
            return None
        return dict(entry)


from queue_exit import queue_exit, queue_timeout_seconds, max_callers


def _as_int(value, default=0):
    try:
        if value is None or value == "":
            return default
        return int(value)
    except (TypeError, ValueError):
        return default


def _as_json(value):
    if isinstance(value, dict):
        return value
    if isinstance(value, (bytes, bytearray)):
        value = value.decode("utf-8", "replace")
    if isinstance(value, str) and value.strip():
        try:
            parsed = json.loads(value)
            return parsed if isinstance(parsed, dict) else {}
        except ValueError:
            return {}
    return {}


def split_agent_name(name):
    """Split "1000@example.com" into the extension and the company it belongs to."""
    text = (name or "").strip()
    if "@" in text:
        left, right = text.split("@", 1)
        return left.strip(), right.strip()
    return text, ""


def strip_device_suffix(extension):
    """The same person answers on a desk phone and in the browser, and each device
    adds its own tag to the name. The person is the same either way."""
    return re.sub(r'_(web|hw|mobile|pstn)$', '', extension or "")


def resolve_extension(row, user_detail):
    """Work out somebody's extension exactly the way the switch does, so the number
    shown on screen and the number that actually rings can never disagree."""
    detail_ext = str(user_detail.get("extension") or "").strip()
    if detail_ext:
        return detail_ext
    from_name = strip_device_suffix(split_agent_name(row.get("name"))[0])
    if from_name:
        return from_name
    contact = str(row.get("contact") or "")
    match = (re.search(r'user/([^@]+)@', contact)
             or re.search(r'sip:([^@]+)@', contact)
             or re.match(r'^([^@]+)@', contact))
    if match:
        return strip_device_suffix(match.group(1))
    return ""


def queue_wrap_seconds(queue):
    """How long somebody spends writing up notes after a call on this queue.

    It is set per queue, not per person: every agent record on this platform
    holds nought, and the real number lives on the queue. Reading only the agent
    record would mean nobody was ever given time to finish their notes.
    """
    if not queue:
        return 0
    settings = queue.get("settings") if isinstance(queue.get("settings"), dict) else {}
    return _as_int(settings.get("wrapup_time")) or _as_int(queue.get("wrap_seconds"))


def queue_ring_strategy(queue):
    """The ring order saved against the queue, used only when the switch does not
    say which one it wants."""
    if not queue:
        return ""
    settings = queue.get("settings") if isinstance(queue.get("settings"), dict) else {}
    strategy = settings.get("ring_strategy")
    if isinstance(strategy, dict):
        return str(strategy.get("value") or "")
    return str(strategy or "")


def wrap_seconds_for(row, wrap_default=0):
    return _as_int(row.get("wrap_up_time")) or _as_int(wrap_default)


# The five wrap-up rules a queue can save (settings.after_call.wrapup_prompt),
# spelt the way the form and campaign-api spell them.
WRAPUP_MODES = ("OPTIONAL", "MANDATORY", "MANDATORY_TIMEOUT",
                "MANDATORY_FORCED_TIMEOUT", "AGENT_REQUESTED")
# MANDATORY has no timer by design. This is the safety net under it: a person
# whose browser never said "done" (closed tab, lost connection) is not kept
# out of every queue for the rest of the day. At least the queue's own timer.
WRAPUP_MANDATORY_CEILING_SECONDS = int(os.environ.get("WRAPUP_MANDATORY_CEILING_SECONDS", "1200") or 1200)


def queue_wrap_mode(queue):
    """The wrap-up rule saved on this queue, or "" when none (or an unknown
    value) is saved - and "" means exactly what happened before rules existed."""
    if not isinstance(queue, dict):
        return ""
    settings = queue.get("settings") if isinstance(queue.get("settings"), dict) else {}
    after = settings.get("after_call") if isinstance(settings.get("after_call"), dict) else {}
    mode = str(after.get("wrapup_prompt") or "").strip().upper()
    return mode if mode in WRAPUP_MODES else ""


def wrap_window(row, now, wrap_default=0):
    """Is this person still writing up their last call, and for how much longer?

    Returns (wrapping, remaining_seconds). remaining is None when there is no
    clock to read - MANDATORY has none - and 0 or more otherwise.

    The rule is read from the row (`wrap_mode`), where wrapup-start / handled
    put it for this call. No rule on the row is the pre-rule behaviour: the
    timer alone, so every queue that never chose a rule is untouched.
    """
    wrap = wrap_seconds_for(row, wrap_default)
    last_end = _as_int(row.get("last_bridge_end"))
    if last_end <= 0:
        return False, None
    mode = str(row.get("wrap_mode") or "").strip().upper()
    if mode not in WRAPUP_MODES:
        if wrap > 0 and now < last_end + wrap:
            return True, last_end + wrap - now
        return False, None
    # The person said they were done with this call's wrap-up.
    if _as_int(row.get("wrapup_ended_at")) >= last_end:
        return False, None
    start = last_end
    if mode == "AGENT_REQUESTED":
        # Only a wrap-up they asked for, and asked for on this call (after it
        # began: a request stamped before the call is a previous call's).
        requested = _as_int(row.get("wrapup_requested_at"))
        began = _as_int(row.get("last_bridge_start"))
        if requested <= 0 or requested < began:
            return False, None
        start = max(requested, last_end)
    if mode == "MANDATORY":
        ceiling = max(wrap, WRAPUP_MANDATORY_CEILING_SECONDS)
        if now < start + ceiling:
            return True, None
        return False, None
    if wrap > 0 and now < start + wrap:
        return True, start + wrap - now
    return False, None


# ---------------------------------------------------------------------------
# Who is on a call, according to the switch itself
# ---------------------------------------------------------------------------
#
# The status field that was supposed to answer this is never written (see the
# patch header). A live channel is the fact underneath it, so it is read
# directly and cached for a moment, because the switch asks this question
# every couple of seconds per waiting caller.

FS_ESL_HOST = os.environ.get("FS_ESL_HOST", "127.0.0.1")
FS_ESL_PORT = int(os.environ.get("FS_ESL_PORT", "8021") or 8021)
FS_ESL_PASSWORD = os.environ.get("FS_ESL_PASSWORD", "")
FS_ESL_CONTAINER = os.environ.get("FS_ESL_CONTAINER", "mcm-freeswitch")
# Short: two callers arriving a second apart must not share a stale answer.
BUSY_CACHE_SECONDS = float(os.environ.get("FS_BUSY_CACHE_SECONDS", "2") or 2)
# The caller is on hold while this runs, so it gives up quickly.
FS_ESL_TIMEOUT = float(os.environ.get("FS_ESL_TIMEOUT", "2") or 2)

_busy_lock = threading.Lock()
_busy_cache = {"at": 0.0, "names": None}
_esl_password_cache = {"value": None}


def _esl_password():
    """The socket password. From the environment when set; otherwise read once
    from the switch's own config, so this works on a box where nobody has
    copied the secret into a second place."""
    if FS_ESL_PASSWORD:
        return FS_ESL_PASSWORD
    if _esl_password_cache["value"] is not None:
        return _esl_password_cache["value"]

    value = ""
    try:
        out = subprocess.run(
            ["docker", "exec", FS_ESL_CONTAINER, "cat",
             "/etc/freeswitch/autoload_configs/event_socket.conf.xml"],
            capture_output=True, text=True, timeout=10,
        ).stdout
        for line in out.splitlines():
            if 'name="password"' in line and 'value="' in line:
                value = line.split('value="', 1)[1].split('"', 1)[0]
                break
    except Exception as e:
        log("warn", "could not read the switch socket password", error=str(e))

    _esl_password_cache["value"] = value
    return value


def _esl_api(command):
    """One api command over the event socket. Returns the body, or "" on any
    problem - callers treat "" as "the switch did not answer"."""
    password = _esl_password()
    if not password:
        return ""

    sock = None
    try:
        sock = socket.create_connection((FS_ESL_HOST, FS_ESL_PORT), timeout=FS_ESL_TIMEOUT)
        sock.settimeout(FS_ESL_TIMEOUT)
        buf = b""

        while b"auth/request" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                return ""
            buf += chunk

        sock.sendall(("auth %s\n\n" % password).encode())
        buf = b""
        while b"\n\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                return ""
            buf += chunk

        sock.sendall(("api %s\n\n" % command).encode())
        buf = b""
        while b"\n\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                return ""
            buf += chunk

        head, _, rest = buf.partition(b"\n\n")
        length = 0
        for line in head.decode("utf-8", "replace").splitlines():
            if line.lower().startswith("content-length:"):
                try:
                    length = int(line.split(":", 1)[1].strip())
                except ValueError:
                    length = 0
        body = rest
        while len(body) < length:
            chunk = sock.recv(4096)
            if not chunk:
                break
            body += chunk
        return body[:length].decode("utf-8", "replace")
    except Exception as e:
        log("warn", "the switch did not answer a channel query", error=str(e))
        return ""
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass


def _endpoint_keys(value):
    """Every "extension@domain" this text could refer to, normalised.

    A channel names the same person several ways - sofia/internal/1000_web@d,
    a presence id of 1000@d, a destination of 1000. Each is reduced to
    extension@domain with the device suffix stripped, so it can be compared
    with an agent's name.
    """
    text = str(value or "").strip().lower()
    if not text or "@" not in text:
        return set()
    # Drop any "sofia/internal/" style prefix before the user part.
    if "/" in text:
        text = text.rsplit("/", 1)[-1]
    user, _, domain = text.partition("@")
    # Trailing ";parameters" or a port on the domain are not part of identity.
    domain = domain.split(";", 1)[0].split(":", 1)[0].strip()
    user = user.split(";", 1)[0].strip()
    if not user or not domain:
        return set()
    plain = strip_device_suffix(user)
    return {"%s@%s" % (plain, domain), "%s@%s" % (user, domain)}


# Channel states that mean somebody is actually on a call. RINGING and EARLY
# are deliberately absent: those are phones ringing, not conversations.
ANSWERED_CALL_STATES = ("active", "held")


def _channel_is_answered(chan):
    """True when this channel is a call in progress rather than one ringing.

    A channel with no state at all is treated as answered: an unfamiliar
    FreeSWITCH build must not silently switch the busy check off and bring back
    the original bug of ringing agents who are mid-conversation.
    """
    state = str(chan.get("callstate") or "").strip().lower()
    if not state:
        return True
    return state in ANSWERED_CALL_STATES


def busy_agent_names(now=None):
    """Names of agents the switch currently shows on a call.

    Returns None when the switch could not be asked, which callers treat as
    "no opinion" and carry on - see the note about failing open.
    """
    started = time.time()
    with _busy_lock:
        if _busy_cache["names"] is not None and (started - _busy_cache["at"]) < BUSY_CACHE_SECONDS:
            return _busy_cache["names"]

    raw = _esl_api("show channels as json")
    if not raw:
        with _busy_lock:
            _busy_cache["at"] = started
            _busy_cache["names"] = None
        return None

    names = set()
    try:
        data = json.loads(raw)
        for chan in (data.get("rows") or []):
            # Answered only. A ringing phone is not a busy agent - under Ring
            # All every offered agent has a channel within milliseconds, and
            # counting those would tell the next caller that a queue full of
            # ringing, unanswered phones has nobody free.
            if not _channel_is_answered(chan):
                continue
            for field in ("name", "presence_id", "cid_num", "dest", "callee_num"):
                names |= _endpoint_keys(chan.get(field))
    except Exception:
        # "0 total." and similar non-JSON replies mean no channels, which is a
        # real answer: nobody is busy.
        if "total" not in raw.lower():
            with _busy_lock:
                _busy_cache["at"] = started
                _busy_cache["names"] = None
            return None

    with _busy_lock:
        _busy_cache["at"] = started
        _busy_cache["names"] = names
    return names


# B7 13 Sep: an agent held for a campaign call is not free for anybody else
_holds = {"at": 0.0, "rows": {}}
_holds_lock = threading.Lock()


def held_agent_names(now=None):
    """Who is held for a campaign call right now, by queue login.

    Never raises and never blocks a decision: a caller is on the line while
    this runs, so a database that cannot be read means "nobody is held" and
    the queue carries on exactly as it did before this existed.
    """
    now = now if now is not None else time.time()
    with _holds_lock:
        if _holds["rows"] is not None and (now - _holds["at"]) < RESERVATION_CACHE_SECONDS:
            return _holds["rows"]
    rows = {}
    try:
        for doc in find_docs(RESERVATIONS, {"expires_at": {"$gt": int(now)}}):
            name = str(doc.get("_id") or "").strip()
            if name:
                rows[name] = doc
    except Exception as e:
        log("warn", "agent holds could not be read; nobody is treated as held", error=str(e))
        rows = {}
    with _holds_lock:
        _holds["at"] = now
        _holds["rows"] = rows
    return rows


def forget_hold(name):
    """Clear the hold on somebody who is now demonstrably on a call.

    The engine releases its own holds at the bridge; this is the second belt,
    for the day an event is lost between the switch and the engine.
    """
    if not name:
        return False
    try:
        done = update_doc(RESERVATIONS, {"_id": name},
                          {"$set": {"expires_at": 0, "released_reason": "the queue put them on a call"}})
    except Exception as e:
        log("warn", "a hold could not be cleared", agent=name, error=str(e))
        return False
    if done:
        with _holds_lock:
            _holds["at"] = 0.0
    return done


def held_for_other_queue(row, now, for_queue=None):
    """The hold standing in this person's way, or None.

    `for_queue` is every name the queue doing the asking is known by. A hold
    taken for THAT queue is not in the way: the call it was taken for is on
    its way into this very queue, and blocking it would starve the call the
    hold exists to protect.
    """
    hold = held_agent_names(now).get(str(row.get("name") or "").strip())
    if not hold:
        return None
    mine = {str(v).strip() for v in (for_queue or ()) if str(v or "").strip()}
    if mine and str(hold.get("queue_id") or "").strip() in mine:
        return None
    return hold


def agent_on_live_call(row):
    """True only when the switch positively shows this agent on a channel."""
    busy = busy_agent_names()
    if not busy:
        return False
    for value in (row.get("name"), row.get("contact")):
        if _endpoint_keys(value) & busy:
            return True
    return False


def ring_state_is_stale(row, now):
    """True when a "phone is ringing" state is too old to still be true.

    `last_status_change` is stamped by every write to the record, so for
    somebody who is being left alone it is the moment the ringing state was
    set. A record that carries no timestamp at all cannot be shown to be
    current, and treating that as "still ringing" is what locks a person out,
    so it counts as stale.
    """
    changed = _as_int(row.get("last_status_change"))
    if changed <= 0:
        return True
    return (now - changed) > RING_STATE_MAX_SECONDS


def duty_state(row, now, wrap_default=0, for_queue=None):
    """What somebody is doing right now, in the same words the rest of the product
    uses. Being free is not the same as being on duty for this queue: somebody can
    be at their desk and deliberately not taking queue calls, which is why "busy"
    and "signed out" are different answers.

    Anything we do not recognise is treated as not available. Ringing a phone
    nobody is sitting at costs the caller another half minute of hold music, so an
    unfamiliar label is the safer thing to skip.
    """
    status = (row.get("status") or "").strip().lower()
    state = (row.get("state") or "").strip().lower()

    if status in LOGGED_OUT_STATUSES or state in LOGGED_OUT_STATUSES:
        return OFF_DUTY
    if status in ON_CALL_STATUSES:
        return ON_A_CALL
    if state in ON_CALL_STATES:
        # A ringing state is transient and is cleared by the browser that set
        # it. When that never happens - the ring ended as NO_USER_RESPONSE and
        # was never reported, the tab was closed, the connection dropped - the
        # person is marked "ringing" for ever and every queue skips them
        # silently. A stale one is therefore ignored.
        #
        # Only the ringing states expire. "in a queue call" and "busy" mean a
        # call is genuinely up and may last an hour, so they still block; and
        # anybody actually on a channel is caught by agent_on_live_call()
        # below, which asks the switch instead of trusting a browser.
        if state not in RINGING_STATES or not ring_state_is_stale(row, now):
            return ON_A_CALL
    # Ringing for a call in some queue right now, whatever THIS queue's row
    # says: the queue script notes every ring before it starts.
    if being_offered(row.get("name"), now):
        return OFFERED
    # B7 13 Sep: an agent held for a campaign call is not free for anybody else
    # Held by the dialer for a campaign call already on its way to them. An
    # actual ring (above) still wins, because that is a call further along
    # than a hold. A lapsed hold is not a hold: held_agent_names filters on
    # the expiry, so nothing the dialer leaves behind can lock a queue out.
    if held_for_other_queue(row, now, for_queue):
        return RESERVED
    # The switch's own view, which is the one that is actually maintained.
    # Placed here so it reaches every ring strategy at once: each of them ends
    # up asking is_ringable(), and is_ringable() asks this.
    if agent_on_live_call(row):
        return ON_A_CALL
    if _as_int(row.get("disconnected_at")) > 0:
        return DISCONNECTED
    if status in BREAK_STATUSES:
        return BUSY
    if status in AVAILABLE_STATUSES:
        wrapping, _ = wrap_window(row, now, wrap_default)
        if wrapping:
            return WRAPPING_UP
        return AVAILABLE
    return OFF_DUTY


def seconds_until_free(row, now, wrap_default=0, for_queue=None):
    """How long until somebody finishing their notes can be rung again."""
    if duty_state(row, now, wrap_default, for_queue) != WRAPPING_UP:
        return None
    _, remaining = wrap_window(row, now, wrap_default)
    if remaining is None:
        return None
    return remaining if remaining > 0 else 0


def missed_too_many(row, now):
    """Somebody whose phone has been left ringing too many times in a row stops
    being offered calls, so callers are not sent to a desk nobody is at.

    The count is only believed while it is fresh. A stale count from a bad
    afternoon last week must not quietly remove somebody from their queue.
    """
    limit = _as_int(row.get("max_no_answer"))
    if limit <= 0:
        return False
    count = _as_int(row.get("no_answer_count"))
    if count < limit:
        return False
    last_change = _as_int(row.get("last_status_change"))
    if last_change > 0 and (now - last_change) > NO_ANSWER_WINDOW_SECONDS:
        return False
    return True


def is_ringable(row, now, wrap_default=0, for_queue=None):
    if not str(row.get("contact") or "").strip():
        return False
    # A suspended or removed person keeps their seat (so a restore is exact)
    # but is never offered a call, whatever their status says.
    if row.get("suspended_member"):
        return False
    if missed_too_many(row, now):
        return False
    return duty_state(row, now, wrap_default, for_queue) == AVAILABLE


def agent_payload(row):
    """The shape the switch reads.

    Two fields are load bearing. The switch prints the name straight into its log
    line, so a missing name stops the call dead; and it dials the contact, so an
    empty contact is a call that rings nowhere. Both are always filled in here,
    and nothing is ever sent as an empty value.
    """
    detail = _as_json(row.get("user_detail"))
    extension = resolve_extension(row, detail)
    name = str(row.get("name") or "").strip()
    if not name:
        name = extension or "unknown"
    payload = {
        "name": name,
        "contact": str(row.get("contact") or "").strip(),
        "extension": extension,
        "status": str(row.get("status") or "").strip(),
        "state": str(row.get("state") or "").strip(),
    }
    ring_contact = str(row.get("ring_contact") or "").strip()
    if ring_contact:
        payload["ring_contact"] = ring_contact
    if detail:
        clean = {}
        for key, value in detail.items():
            if value is None:
                continue
            clean[key] = value
        if clean:
            payload["user_detail"] = clean
    return payload


# ---------------------------------------------------------------------------
# The decision itself
# ---------------------------------------------------------------------------

RING_ALL = "ring-all"


def normalize_strategy(value):
    """Accept every spelling of a ring strategy the product has ever used, and
    settle on one name for each. Written to match the switch exactly, so the same
    queue behaves the same way whichever side asks the question."""
    text = (value or "").strip().lower()
    text = re.sub(r'[\s_]+', '-', text)
    if text in ("", "linear", "call-linear", "sequentially-by-agent-order"):
        return "top-down"
    if text == "ringall":
        return RING_ALL
    if text == "longest-idle":
        return "longest-idle-agent"
    if text in ("least-talk-time", "least-talk"):
        return "agent-with-least-talk-time"
    if text in ("fewest-calls", "fewest-call"):
        return "agent-with-fewest-calls"
    return text


def order_agents(rows, strategy, tiers, now):
    """Put the eligible people in the order they should be tried.

    The order is the whole difference between one queue and another, so each
    strategy sorts on the figure that actually defines it rather than on a
    convenient stand-in.
    """
    def tier_key(row):
        tier = tiers.get(row.get("name")) or {}
        return (tier.get("level", 0), tier.get("position", 0), str(row.get("name") or ""))

    ordered = list(rows)
    if strategy == "longest-idle-agent":
        # Whoever has been off the phone longest goes first, so the work spreads
        # instead of landing on the same person all morning.
        ordered.sort(key=lambda r: (_as_int(r.get("last_bridge_end")), tier_key(r)))
    elif strategy == "agent-with-least-talk-time":
        ordered.sort(key=lambda r: (_as_int(r.get("talk_time")), tier_key(r)))
    elif strategy == "agent-with-fewest-calls":
        ordered.sort(key=lambda r: (_as_int(r.get("calls_answered")), tier_key(r)))
    elif strategy == "round-robin":
        ordered.sort(key=lambda r: (_as_int(r.get("last_offered_call")), tier_key(r)))
    elif strategy == "random":
        random.shuffle(ordered)
    else:
        # Top down, and anything unrecognised: the order the queue was set up in.
        ordered.sort(key=tier_key)
    return ordered


ESCALATION_STEP_MIN = 15
ESCALATION_STEP_MAX = 600

LAST_AGENT_MODES = ("QUEUE_MEMBERS_ONLY", "ANY_AGENT")
LAST_AGENT_WINDOW_MAX_HOURS = 720


def queue_last_agent_setting(queue):
    """(mode, window_seconds) from the queue's after-call block; ("", 0) when off."""
    settings = queue.get("settings") if isinstance(queue, dict) else None
    after = settings.get("after_call") if isinstance(settings, dict) else None
    block = after.get("last_agent") if isinstance(after, dict) else None
    if not isinstance(block, dict):
        return "", 0
    mode = str(block.get("mode") or "").strip().upper()
    if mode not in LAST_AGENT_MODES:
        return "", 0
    hours = _as_int(block.get("window_hours"), 24)
    hours = max(1, min(LAST_AGENT_WINDOW_MAX_HOURS, hours))
    return mode, hours * 3600


def queue_min_rating(queue):
    """The lowest rating allowed in the first ring, 0 when there is no bar."""
    settings = queue.get("settings") if isinstance(queue, dict) else None
    block = settings.get("escalation") if isinstance(settings, dict) else None
    if not isinstance(block, dict):
        return 0
    return max(0, min(100, _as_int(block.get("minimum_rating"), 0)))


def member_ratings(queue):
    """{extension: rating} for this queue's members. Unrated is 100: a queue that
    has never rated anybody must behave exactly as before."""
    ratings = {}
    members = queue.get("members") if isinstance(queue, dict) else None
    if isinstance(members, str):
        try:
            members = json.loads(members)
        except Exception:
            members = None
    for member in members or []:
        if not isinstance(member, dict):
            continue
        extension = strip_device_suffix(str(member.get("extension") or member.get("value") or "").strip())
        if not extension:
            continue
        raw = member.get("rating")
        ratings[extension] = 100 if raw is None or raw == "" else max(0, min(100, _as_int(raw, 100)))
    return ratings


def rating_of(row, ratings):
    extension = strip_device_suffix(split_agent_name(str(row.get("name") or ""))[0])
    return ratings.get(extension, 100) if ratings else 100


def remember_last_agent(domain, queue_id, caller, agent_name, now):
    """Write down who took this caller's call, so they can be asked for again."""
    caller = str(caller or "").strip()
    if not caller or caller == "unknown" or not agent_name or not domain:
        return False
    try:
        get_database()[LAST_AGENTS].update_one(
            {"domain": domain, "queue_id": str(queue_id or ""), "caller": caller},
            {"$set": {"agent": agent_name, "at": int(now)}},
            upsert=True,
        )
        return True
    except Exception as e:
        log("error", "could not remember the last agent", caller=caller, error=str(e))
        return False


def last_agent_for(domain, queue_id, caller, mode, window_seconds, now):
    """The agent this caller spoke to last, within the window, or None."""
    caller = str(caller or "").strip()
    if not caller or caller == "unknown" or not mode or window_seconds <= 0:
        return None
    query = {"domain": domain, "caller": caller, "at": {"$gte": int(now) - int(window_seconds)}}
    if mode == "QUEUE_MEMBERS_ONLY":
        query["queue_id"] = str(queue_id or "")
    try:
        rows = find_docs(LAST_AGENTS, query, {"_id": 0, "agent": 1, "at": 1}, limit=20)
    except Exception as e:
        log("error", "last agent lookup failed", caller=caller, error=str(e))
        return None
    rows = sorted(rows or [], key=lambda r: _as_int(r.get("at")), reverse=True)
    return str(rows[0].get("agent") or "") or None if rows else None


ROUTING_EVALUATIONS = ("ALL", "ANY")


def queue_routing(queue):
    """(required skill ids, minimum stars, evaluation) as the queue's admin chose.

    An empty list means the queue asks for nothing and rings exactly as before.
    Stars are clamped to 1-5; anything unrecognised as the evaluation means ALL,
    the stricter reading, because a queue that named two skills meant both."""
    settings = queue.get("settings") if isinstance(queue, dict) else None
    if isinstance(settings, str):
        try:
            settings = json.loads(settings)
        except Exception:
            settings = None
    block = settings.get("routing") if isinstance(settings, dict) else None
    if not isinstance(block, dict):
        return [], 0, "ALL"
    raw = block.get("required_skills")
    if isinstance(raw, str):
        raw = [raw]
    required = []
    for value in raw or []:
        value = str(value or "").strip()
        if value and value not in required:
            required.append(value)
    if not required:
        return [], 0, "ALL"
    stars = max(1, min(5, _as_int(block.get("min_stars"), 1)))
    evaluation = str(block.get("evaluation") or "ALL").strip().upper()
    if evaluation not in ROUTING_EVALUATIONS:
        evaluation = "ALL"
    return required, stars, evaluation


def skill_stars_of(row):
    """{skill id: stars} for one person, from the copy on their queue row."""
    detail = _as_json(row.get("user_detail")) or {}
    stars = detail.get("skill_stars")
    if isinstance(stars, str):
        try:
            stars = json.loads(stars)
        except Exception:
            stars = None
    if not isinstance(stars, dict):
        return {}
    out = {}
    for key, value in stars.items():
        n = _as_int(value, 0)
        if n > 0:
            out[str(key)] = n
    return out


def holds_skills(row, required, min_stars, evaluation, caller_skills=()):
    """Whether this person can take a call that needs these skills. The
    queue's own skills count as the queue says (all, or any one); a skill the
    caller chose on the menu is always required on top."""
    if not required and not caller_skills:
        return True
    stars = skill_stars_of(row)
    if any(stars.get(skill, 0) < min_stars for skill in caller_skills or ()):
        return False
    if not required:
        return True
    hits = [stars.get(skill, 0) >= min_stars for skill in required]
    return any(hits) if evaluation == "ANY" else all(hits)


def skill_score(row, required, evaluation, caller_skills=()):
    """How well this person fits: the sum of their stars across the skills asked
    for (ANY: the best single one), plus their stars on what the caller chose.
    Higher rings first."""
    if not required and not caller_skills:
        return 0
    stars = skill_stars_of(row)
    extra = sum(stars.get(skill, 0) for skill in caller_skills or ())
    if not required:
        return extra
    values = [stars.get(skill, 0) for skill in required]
    return (max(values) if evaluation == "ANY" else sum(values)) + extra


def skill_stages(min_stars):
    """The bars the ring passes through as it widens: the queue's own minimum,
    then one star (only when the minimum was higher), then no requirement (0)."""
    stages = [max(1, min(5, int(min_stars or 1)))]
    if stages[0] > 1:
        stages.append(1)
    stages.append(0)
    return stages


def skill_names_list(ids, rows):
    """Names for these skill ids where any row knows them, else the ids."""
    names = {}
    for row in rows:
        detail = _as_json(row.get("user_detail")) or {}
        known = detail.get("skill_names")
        if isinstance(known, str):
            try:
                known = json.loads(known)
            except Exception:
                known = None
        if isinstance(known, dict):
            for key, value in known.items():
                if value and str(key) not in names:
                    names[str(key)] = str(value)
    return [names.get(str(skill), str(skill)) for skill in ids or []]


def skill_label(required, rows):
    """The skills by name where any row knows the name, else by id, so the log
    line reads 'Accounting' rather than a 24-character id when it can."""
    names = {}
    for row in rows:
        detail = _as_json(row.get("user_detail")) or {}
        known = detail.get("skill_names")
        if isinstance(known, str):
            try:
                known = json.loads(known)
            except Exception:
                known = None
        if isinstance(known, dict):
            for key, value in known.items():
                if value and str(key) not in names:
                    names[str(key)] = str(value)
    return ", ".join(names.get(skill, skill) for skill in required)


RELAX_MODES = ("ladder", "never", "one_star", "drop", "one_star_then_drop")
ORDER_MODES = ("best_first", "fair")


def queue_requirements(queue):
    """(rows, order) from settings.routing.requirements, one row per category.

    rows is None when the queue has no such list, so the flat required_skills
    (queue_routing) decides exactly as it did before. Each row:
        {category_id, category_name, skills[], min_stars 1-5, match ALL|ANY,
         weight 1-5, relax <RELAX_MODES>, after <seconds>}
    order is "best_first" (score decides) or "fair" (the ring strategy does)."""
    settings = queue.get("settings") if isinstance(queue, dict) else None
    if isinstance(settings, str):
        try:
            settings = json.loads(settings)
        except Exception:
            settings = None
    block = settings.get("routing") if isinstance(settings, dict) else None
    if not isinstance(block, dict):
        return None, "best_first"
    order = str(block.get("order") or "best_first").strip().lower()
    if order not in ORDER_MODES:
        order = "best_first"
    raw = block.get("requirements")
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            raw = None
    if not isinstance(raw, list):
        return None, order
    rows = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        ids = item.get("skill_ids")
        if ids is None:
            ids = item.get("skills")
        if isinstance(ids, str):
            ids = [ids]
        skills = []
        for value in ids or []:
            value = str(value or "").strip()
            if value and value not in skills:
                skills.append(value)
        if not skills:
            continue
        relax = item.get("relax") if isinstance(item.get("relax"), dict) else {}
        to = str(relax.get("to") or "never").strip().lower()
        if to not in RELAX_MODES:
            to = "never"
        rows.append({
            "category_id": str(item.get("category_id") or ""),
            "category_name": str(item.get("category_name") or ""),
            "skills": skills,
            "min_stars": max(1, min(5, _as_int(item.get("min_stars"), 1))),
            "match": "ALL" if str(item.get("match") or "ANY").strip().upper() == "ALL" else "ANY",
            "weight": max(1, min(5, _as_int(item.get("weight"), 1))),
            "relax": to,
            "after": max(0, _as_int(relax.get("after_seconds"), 0)),
        })
    return (rows if rows else None), order


def legacy_requirement_rows(required, min_stars, evaluation):
    """The flat list as one row that follows the ring's own widening ladder."""
    if not required:
        return []
    return [{
        "category_id": "", "category_name": "",
        "skills": list(required),
        "min_stars": max(1, min(5, int(min_stars or 1))),
        "match": "ALL" if evaluation == "ALL" else "ANY",
        "weight": 1, "relax": "ladder", "after": 0,
    }]


def narrow_rows(spec, chosen, default_bar):
    """The caller's own choice narrows the row its skill sits in: "press 2 for
    Spanish" shrinks a Spanish-or-French row to Spanish. A chosen skill that
    belongs to no row is a row of its own, checked at default_bar, widening
    with the ring - which is what a caller's choice always did."""
    out = []
    used = set()
    for row in spec:
        row = dict(row)
        row["original"] = list(row["skills"])
        inside = [s for s in chosen if s in row["skills"]]
        if inside:
            row["skills"] = inside
            row["narrowed"] = True
            used.update(inside)
        out.append(row)
    for skill in chosen:
        if skill in used:
            continue
        used.add(skill)
        out.append({
            "category_id": "", "category_name": "",
            "skills": [skill], "original": [skill],
            "min_stars": max(1, int(default_bar or 1)),
            "match": "ANY", "weight": 1, "relax": "ladder", "after": 0,
            "caller": True,
        })
    return out


def row_bar(row, step_index, waited, widen):
    """The lowest rating this row asks for right now; 0 when it has relaxed away."""
    relax = row.get("relax") or "ladder"
    floor = int(row.get("min_stars") or 1)
    if relax == "ladder":
        if not widen:
            return floor
        stages = skill_stages(floor)
        return stages[min(step_index, len(stages) - 1)]
    if relax == "never":
        return floor
    after = int(row.get("after") or 0)
    if waited < after:
        return floor
    if relax == "one_star":
        return 1
    if relax == "drop":
        return 0
    if relax == "one_star_then_drop":
        return 1 if waited < 2 * after else 0
    return floor


def row_next_change(row, waited):
    """Seconds until this row's own clock next changes its bar, if it has one."""
    relax = row.get("relax") or "ladder"
    after = int(row.get("after") or 0)
    if relax not in ("one_star", "drop", "one_star_then_drop") or after <= 0:
        return []
    if waited < after:
        return [after - waited]
    if relax == "one_star_then_drop" and waited < 2 * after:
        return [2 * after - waited]
    return []


def row_holds(stars, row, bar=None):
    """Whether these stars meet one row at its bar (any one skill, or all)."""
    bar = row["bar"] if bar is None else bar
    if bar <= 0:
        return True
    hits = [stars.get(skill, 0) >= bar for skill in row["skills"]]
    return all(hits) if row.get("match") == "ALL" else any(hits)


def row_score(stars, row):
    """The person's best star in the row (sum for ALL) times the row's weight."""
    values = [stars.get(skill, 0) for skill in row["skills"]]
    base = sum(values) if row.get("match") == "ALL" else max(values or [0])
    return base * int(row.get("weight") or 1)


def requirement_score(stars, spec):
    return sum(row_score(stars, row) for row in spec if row.get("bar", 0) > 0)


def requirement_text(row, rows, bar=None):
    """"Spanish or French at 3+ stars", the way the reason line says it."""
    names = skill_names_list(row["skills"], rows)
    text = (" and " if row.get("match") == "ALL" else " or ").join(names)
    if row.get("caller"):
        text = "%s which the caller asked for" % text
    elif row.get("narrowed"):
        text = "%s (the caller's choice)" % text
    bar = row.get("bar", 0) if bar is None else bar
    if bar > 1:
        text += " at %d+ stars" % bar
    return text


def apply_requirements(spec, rows, ringable, caller_skills=()):
    """Keep only the people who meet every row in force, set aside what nobody
    on the queue can meet, and say so. Marks each row's state (held, relaxed,
    dropped, waived) in place. Returns
    (counted_rows, ringable, note, waived, caller_waived, in_force)."""
    roster = [skill_stars_of(r) for r in rows]
    waived = False
    caller_waived = False

    def satisfies_all(stars):
        return all(row_holds(stars, row) for row in spec if row["bar"] > 0)

    def give_way(row):
        row["state"] = "waived"
        row["bar"] = 0

    for row in spec:
        row["state"] = ""
        if row["bar"] <= 0:
            row["state"] = "dropped"
            continue
        if any(row_holds(stars, row) for stars in roster):
            row["state"] = "relaxed" if row["bar"] < row["min_stars"] else "held"
            continue
        # Nobody on the queue holds this row at its bar. The caller's own
        # narrowing gives way first: the queue still gets its language row,
        # just not the language the caller pressed.
        if row.get("narrowed"):
            widened = dict(row, skills=row["original"])
            if any(row_holds(stars, widened) for stars in roster):
                row["skills"] = list(row["original"])
                row["narrowed"] = False
                row["caller_waived"] = True
                caller_waived = True
                row["state"] = "relaxed" if row["bar"] < row["min_stars"] else "held"
                continue
        if row.get("caller"):
            row["caller_waived"] = True
            caller_waived = True
        else:
            waived = True
        give_way(row)

    # Each row may be held by somebody and still nobody holds all of them
    # together. Undo the caller's narrowing first, then set rows aside
    # lightest weight first (the later row on a tie) until somebody qualifies.
    if spec and not any(satisfies_all(stars) for stars in roster):
        for row in spec:
            if row.get("narrowed"):
                row["skills"] = list(row["original"])
                row["narrowed"] = False
                row["caller_waived"] = True
                caller_waived = True
        if not any(satisfies_all(stars) for stars in roster):
            order = sorted([r for r in spec if r["bar"] > 0],
                           key=lambda r: (int(r.get("weight") or 1), -spec.index(r)))
            for row in order:
                if row.get("caller"):
                    row["caller_waived"] = True
                    caller_waived = True
                else:
                    waived = True
                give_way(row)
                if any(satisfies_all(stars) for stars in roster):
                    break

    # A caller's choice that was the only thing asked for and that nobody
    # holds is the whole requirement being waived, not a narrowing set aside.
    if caller_waived and not any(not r.get("caller") for r in spec):
        waived, caller_waived = True, False

    in_force = [row for row in spec if row["bar"] > 0]
    set_aside = [row for row in spec if row["state"] == "waived" and not row.get("caller")]
    dropped = [row for row in spec if row["state"] == "dropped"]
    picked = [s for s in caller_skills or () if any(
        row.get("caller_waived") and s in (row["original"] if row.get("caller") else row["original"])
        for row in spec)]
    picked_text = ", ".join(skill_names_list(picked, rows)) if picked else ""

    if not in_force:
        gave_way = [row for row in spec if row["state"] == "waived"]
        if gave_way:
            label = ", and ".join(requirement_text(row, rows, row["relax_bar"]) for row in gave_way)
            note = " (nobody on this queue holds %s, so the skill requirement was ignored)" % label
        else:
            note = " (skill requirement dropped for this round)"
        return rows, ringable, note, waived, caller_waived, in_force

    counted = [r for r, stars in zip(rows, roster) if satisfies_all(stars)]
    kept = [r for r in ringable if satisfies_all(skill_stars_of(r))]
    held_back = len(ringable) - len(kept)
    label = ", and ".join(requirement_text(row, rows) for row in in_force)
    extras = ""
    for row in set_aside:
        extras += "; nobody here holds %s, so it was set aside" % requirement_text(row, rows, row["relax_bar"])
    for row in dropped:
        extras += "; %s dropped for now" % requirement_text(row, rows, 0)
    if caller_waived and picked_text:
        extras += "; nobody here holds %s, which the caller asked for" % picked_text
    if held_back:
        extras += "; %d without it held back" % held_back
    note = " (needs %s%s)" % (label, extras)
    return counted, kept, note, waived, caller_waived, in_force


PRIORITY_DEFAULT = 5
PRIORITY_ALIVE_SECONDS = float(os.environ.get("PRIORITY_ALIVE_SECONDS", "8"))
PRIORITY_RETRY_SECONDS = 3


def queue_priority(queue):
    """1 (lowest) to 10 (highest); 5 when the queue never said."""
    settings = queue.get("settings") if isinstance(queue, dict) else None
    if isinstance(settings, str):
        try:
            settings = json.loads(settings)
        except Exception:
            settings = None
    block = settings.get("routing") if isinstance(settings, dict) else None
    if not isinstance(block, dict):
        return PRIORITY_DEFAULT
    return max(1, min(10, _as_int(block.get("priority"), PRIORITY_DEFAULT)))


# MCM_CAMPAIGN_DELIVERY_V1 (14 Oct 2026): a campaign's queue rings as one ring.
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


def plan_for(queue, rows, tiers, strategy, waited, tried, now, caller_skills=()):
    """Who this caller's queue would ring right now. One place, so the handler
    and the priority check cannot drift apart on what a queue's rules mean."""
    widen, step_seconds = queue_escalation(queue)
    required_skills, min_stars, evaluation = queue_routing(queue)
    requirements, order = queue_requirements(queue)
    # B7 13 Sep: an agent held for a campaign call is not free for anybody else
    # Every name this queue answers to. A person held for THIS queue is still
    # offered to it - the held call is coming here - and to nothing else.
    for_queue = queue_identifiers(str((queue or {}).get("_id") or ""), queue)
    tiers = campaign_flat_tiers(queue, tiers)  # MCM_CAMPAIGN_DELIVERY_V1
    return decide_ring(
        rows, tiers, strategy, waited,
        already_tried=tried,
        now=now,
        step_seconds=step_seconds,
        wrap_default=queue_wrap_seconds(queue),
        widen=widen,
        ratings=member_ratings(queue),
        min_rating=queue_min_rating(queue),
        required_skills=required_skills,
        min_stars=min_stars,
        evaluation=evaluation,
        caller_skills=caller_skills,
        requirements=requirements,
        order=order,
        for_queue=for_queue,
    )


DEFAULT_HANDLE_SECONDS = 180
MAX_ESTIMATE_SECONDS = 3600

# The measured pace: seconds a caller waits per place in the line, from this
# hour's callers. Used once there are enough samples; otherwise the
# handle-time model above stands in.
PACE_WINDOW_SECONDS = 3600
PACE_MIN_SAMPLES = 3
PACE_MAX_SAMPLES = 200
PACE_MIN_SECONDS_PER_POSITION = 5
PACE_MAX_SECONDS_PER_POSITION = 900

_pace = {}
_pace_lock = threading.Lock()


def record_pace(queue_key, position, waited, now=None):
    """One caller handed to somebody: their wait so far, per place they had
    in the line when they joined. Kept for an hour."""
    now = now if now is not None else time.time()
    try:
        position = int(position)
        waited = float(waited)
    except (TypeError, ValueError):
        return
    if not queue_key or position <= 0 or waited < 0:
        return
    with _pace_lock:
        samples = _pace.setdefault(queue_key, [])
        samples.append((now, waited / float(position)))
        cutoff = now - PACE_WINDOW_SECONDS
        samples[:] = [s for s in samples if s[0] >= cutoff][-PACE_MAX_SAMPLES:]


def measured_seconds_per_position(queue_key, now=None):
    """The average pace of this hour's callers on this queue, or None when
    fewer than PACE_MIN_SAMPLES of them have been seen."""
    now = now if now is not None else time.time()
    if not queue_key:
        return None
    with _pace_lock:
        samples = [per for when, per in _pace.get(queue_key, ())
                   if now - when <= PACE_WINDOW_SECONDS]
    if len(samples) < PACE_MIN_SAMPLES:
        return None
    return sum(samples) / float(len(samples))


def average_handle_seconds(rows):
    """How long this queue's calls actually take, from the agents' own counters.
    Falls back to three minutes when the queue has never answered anything."""
    talk = sum(max(0, _as_int(r.get("talk_time"))) for r in rows)
    answered = sum(max(0, _as_int(r.get("calls_answered"))) for r in rows)
    if answered <= 0 or talk <= 0:
        return DEFAULT_HANDLE_SECONDS
    return max(15, min(3600, int(round(talk / float(answered)))))


# ---------------------------------------------------------------------------
# In-queue callbacks
# ---------------------------------------------------------------------------

def queue_callback_setting(queue):
    """settings.waiting.callback with its limits applied; {} when the queue
    never had the block at all. `enabled` is read by the switch, not here:
    a request that arrives was offered by the switch, and is honoured."""
    settings = queue.get("settings") if isinstance(queue, dict) else None
    if isinstance(settings, str):
        try:
            settings = json.loads(settings)
        except Exception:
            settings = None
    waiting = settings.get("waiting") if isinstance(settings, dict) else None
    block = waiting.get("callback") if isinstance(waiting, dict) else None
    if not isinstance(block, dict):
        return {}
    return {
        "enabled": block.get("enabled") is True,
        "max_attempts": max(1, min(10, _as_int(block.get("max_attempts"), CALLBACK_DEFAULTS["max_attempts"]))),
        "retry_after_minutes": max(1, min(240, _as_int(block.get("retry_after_minutes"), CALLBACK_DEFAULTS["retry_after_minutes"]))),
        "expires_after_hours": max(1, min(168, _as_int(block.get("expires_after_hours"), CALLBACK_DEFAULTS["expires_after_hours"]))),
    }


def nats_publish(subject, payload):
    """One fire-and-forget publish, with no driver: the same eleven lines the
    call-history writer uses. False on any problem; never raises."""
    try:
        data = json.dumps(payload, default=str).encode("utf-8")
        with socket.create_connection((NATS_HOST, NATS_PORT), timeout=1.0) as sock:
            sock.settimeout(1.0)
            sock.recv(4096)  # the server's INFO line
            sock.sendall(b'CONNECT {"verbose":false,"pedantic":false}\r\n')
            sock.sendall(("PUB %s %d\r\n" % (subject, len(data))).encode("utf-8") + data + b"\r\n")
        return True
    except Exception as e:
        log("error", "callback originate not published", subject=subject, error=str(e))
        return False


_callback_cache = {}
_callback_lock = threading.Lock()
_callback_index_ready = False


def _callbacks():
    return get_database()[QUEUE_CALLBACKS]


def _ensure_callback_index():
    global _callback_index_ready
    if _callback_index_ready:
        return
    try:
        _callbacks().create_index([("queue_id", 1), ("status", 1)])
        _callback_index_ready = True
    except Exception as e:
        log("warn", "callback index not created", error=str(e))


def _forget_callbacks(queue_key=None):
    with _callback_lock:
        if queue_key is None:
            _callback_cache.clear()
        else:
            _callback_cache.pop(queue_key, None)


def waiting_callbacks(queue_key, now):
    """The callbacks still holding a place on this queue: asked for, or being
    rung right now. One the customer has answered is a live caller already
    (see link_return_call) and is not counted twice."""
    with _callback_lock:
        hit = _callback_cache.get(queue_key)
        if hit and hit[0] > now:
            return hit[1]
    try:
        rows = list(_callbacks().find(
            {"queue_id": queue_key, "status": {"$in": ["pending", "dialing"]}},
            {"_id": 1, "first_seen": 1, "status": 1, "number": 1, "requested_at": 1}))
    except Exception as e:
        log("warn", "callbacks not read", queue=queue_key, error=str(e))
        rows = []
    with _callback_lock:
        _callback_cache[queue_key] = (now + CALLBACK_CACHE_SECONDS, rows)
    return rows


def callbacks_ahead(queue_key, first_seen, now):
    return sum(1 for r in waiting_callbacks(queue_key, now)
               if _as_int(r.get("first_seen")) < first_seen)


def callers_ahead(queue_key, call_uuid, first_seen, now):
    """How many callers are already waiting on this queue - the ones still
    polling, which is the same liveness the priority check uses, plus the
    ones who asked to be called back and are keeping their place."""
    with _calls_lock:
        live = sum(1 for k, v in _calls.items()
                   if k != call_uuid and v.get("queue") == queue_key
                   and now - v.get("last_seen", 0) <= PRIORITY_ALIVE_SECONDS
                   and v.get("first_seen", now) < first_seen)
    return live + callbacks_ahead(queue_key, first_seen, now)


def create_callback(queue_key, body, now):
    """Write down a caller who would rather be called back.

    Returns (row, note). note is "" for a new row, "duplicate" when this
    number already has an open callback on this queue (the existing row is
    returned - one at a time per number), or "number" when there is nothing
    to ring. The place kept is the ORIGINAL call's first_seen, from this
    service's own memory of the call; failing that, now minus the wait the
    switch reports."""
    number = re.sub(r"\D", "", str(body.get("number") or ""))
    if len(number) < 7:
        return None, "number"
    call_uuid = str(body.get("call_uuid") or "").strip()
    with _calls_lock:
        entry = dict(_calls.get(call_uuid) or {})
    waited = max(0, _as_int(body.get("waited"), 0))
    first_seen = _as_int(entry.get("first_seen"), 0) or int(now - waited)
    try:
        _, _, queue = cached_queue_agents(queue_key, load_queue_roster, now)
    except Exception as e:
        log("warn", "queue not read for the callback", queue=queue_key, error=str(e))
        queue = {}
    setting = queue_callback_setting(queue) or dict(CALLBACK_DEFAULTS)
    _ensure_callback_index()
    existing = _callbacks().find_one(
        {"queue_id": queue_key, "number": number, "status": {"$in": list(CALLBACK_OPEN_STATUSES)}})
    if existing:
        return existing, "duplicate"
    skills = body.get("skills") or []
    if isinstance(skills, str):
        skills = [s.strip() for s in skills.split(",") if s.strip()]
    row = {
        "_id": uuid.uuid4().hex,
        "queue_id": queue_key,
        "queue_name": str(body.get("queue_name") or (queue or {}).get("name") or ""),
        "queue_exten": str(body.get("queue_exten") or (queue or {}).get("extension") or ""),
        "domain": str(body.get("domain") or (queue or {}).get("domain") or ""),
        "company_uuid": str(body.get("company_uuid") or (queue or {}).get("company_uuid") or ""),
        "number": number,
        "caller_name": str(body.get("caller_name") or ""),
        "caller_number": str(body.get("caller_number") or ""),
        # The number they dialled, presented on the return call so they
        # recognise it.
        "did": re.sub(r"\D", "", str(body.get("did") or "")),
        "requested_at": int(now),
        "first_seen": int(first_seen),
        "position_at_request": _as_int(body.get("position"), 0),
        "wait_so_far": int(waited),
        "skills": list(skills),
        "priority": queue_priority(queue),
        "status": "pending",
        "attempts": 0,
        "max_attempts": setting["max_attempts"],
        "retry_after_seconds": setting["retry_after_minutes"] * 60,
        "expires_at": int(now + setting["expires_after_hours"] * 3600),
        "next_attempt_at": int(now),
        "last_attempt_at": 0,
        "dial_deadline": 0,
        "original_call_uuid": call_uuid,
        "return_call_uuid": "",
        "return_sip_call_id": "",
        "agent": "",
        "outcome": "",
        "updated_at": int(now),
    }
    _callbacks().insert_one(row)
    _forget_callbacks(queue_key)
    log("info", "callback requested", queue=queue_key, number=number[-4:].rjust(len(number), "*"),
        position=row["position_at_request"], waited=waited, id=row["_id"])
    return row, ""


def callback_originate_payload(row, queue, sip_call_id):
    """The originate request, in the shape the campaign dialer already sends
    and esl-manager already accepts. campaignType and contactId are what the
    dialplan reads back (X-CampaignType, X-ContactUuid) to run the callback
    branch instead of the campaign one."""
    return {
        "companyId": str(row.get("company_uuid") or (queue or {}).get("company_uuid") or ""),
        "siteId": None,
        "campaignName": "Callback: %s" % (row.get("queue_name") or ""),
        "campaignId": "",
        "campaignNumberId": "",
        "domain": str(row.get("domain") or (queue or {}).get("domain") or ""),
        "forwardValue": str(row.get("queue_id") or ""),
        "campaignType": CALLBACK_CAMPAIGN_TYPE,
        "amd": None,
        "autoAnswer": None,
        "ringTimeout": 30,
        "campaignStatus": "",
        "contactName": str(row.get("caller_name") or ""),
        "contactId": str(row.get("_id")),
        "callerId": str(row.get("did") or ""),
        "contactPhone": str(row.get("number") or ""),
        "sipCallId": sip_call_id,
    }


def attempt_failed(row, now, why):
    """A return call that did not reach an agent: back in line for the retry
    clock, or failed once the attempts are used up. The place is kept."""
    attempts = _as_int(row.get("attempts"))
    if attempts >= max(1, _as_int(row.get("max_attempts"), CALLBACK_DEFAULTS["max_attempts"])):
        status, nxt = "failed", 0
    else:
        status, nxt = "pending", int(now + max(60, _as_int(row.get("retry_after_seconds"), 900)))
    _callbacks().update_one({"_id": row.get("_id")}, {"$set": {
        "status": status, "next_attempt_at": nxt, "dial_deadline": 0,
        "return_call_uuid": "", "outcome": why, "updated_at": int(now)}})
    _forget_callbacks(row.get("queue_id"))
    log("info", "callback attempt missed", id=row.get("_id"), why=why, attempts=attempts, now=status)
    return status


def start_callback(row, queue, now):
    """Ask esl-manager to ring the customer. True when the request went out."""
    if not row.get("did"):
        _callbacks().update_one({"_id": row.get("_id")}, {"$set": {
            "status": "failed", "outcome": "no_caller_id", "updated_at": int(now)}})
        _forget_callbacks(row.get("queue_id"))
        log("warn", "callback has no number to present, failed", id=row.get("_id"))
        return False
    attempts = _as_int(row.get("attempts")) + 1
    sip_call_id = str(uuid.uuid4())
    result = _callbacks().update_one({"_id": row.get("_id"), "status": "pending"}, {"$set": {
        "status": "dialing", "attempts": attempts, "last_attempt_at": int(now),
        "dial_deadline": int(now + CALLBACK_ATTEMPT_SECONDS), "return_sip_call_id": sip_call_id,
        "outcome": "", "updated_at": int(now)}})
    if not getattr(result, "matched_count", 0):
        return False
    _forget_callbacks(row.get("queue_id"))
    payload = callback_originate_payload(row, queue, sip_call_id)
    if not nats_publish(CALLBACK_ORIGINATE_SUBJECT, [payload]):
        attempt_failed(dict(row, attempts=attempts), now, "not_published")
        return False
    log("info", "callback dialled", id=row.get("_id"), queue=row.get("queue_id"),
        attempt=attempts, sip_call_id=sip_call_id)
    return True


def sweep_callbacks(now):
    """One pass: expire the old, retry the missed, and start the next return
    call on every queue whose turn it is. Called by the scheduler thread."""
    now = int(now)
    summary = {"started": 0, "missed": 0, "expired": 0, "waiting": 0}
    try:
        rows = list(_callbacks().find({"status": {"$in": list(CALLBACK_OPEN_STATUSES)}}))
    except Exception as e:
        log("warn", "callback sweep skipped", error=str(e))
        return summary
    by_queue = {}
    busy_queues = set()
    for row in rows:
        status = row.get("status")
        queue_key = str(row.get("queue_id") or "")
        if status == "dialing":
            if _as_int(row.get("dial_deadline")) and now >= _as_int(row.get("dial_deadline")):
                attempt_failed(row, now, "no_answer")
                summary["missed"] += 1
            else:
                busy_queues.add(queue_key)
            continue
        if status == "answered":
            with _calls_lock:
                leg = _calls.get(str(row.get("return_call_uuid") or ""))
                alive = bool(leg) and now - leg.get("last_seen", 0) <= PRIORITY_ALIVE_SECONDS + CALLBACK_ANSWERED_GRACE_SECONDS
            if alive:
                busy_queues.add(queue_key)
            else:
                attempt_failed(row, now, "left_queue")
                summary["missed"] += 1
            continue
        if _as_int(row.get("expires_at")) and now >= _as_int(row.get("expires_at")):
            _callbacks().update_one({"_id": row.get("_id")}, {"$set": {
                "status": "expired", "outcome": "expired", "updated_at": now}})
            _forget_callbacks(queue_key)
            summary["expired"] += 1
            continue
        summary["waiting"] += 1
        by_queue.setdefault(queue_key, []).append(row)
    if not CALLBACK_DISPATCH:
        return summary
    for queue_key, pending in by_queue.items():
        # One return call at a time per queue: the next starts when this one
        # is answered and joined, missed, or declined.
        if queue_key in busy_queues:
            continue
        pending.sort(key=lambda r: (_as_int(r.get("first_seen")), str(r.get("_id"))))
        due = [r for r in pending if _as_int(r.get("next_attempt_at")) <= now]
        if not due:
            continue
        row = due[0]
        # Their turn? A caller still holding who joined earlier goes first.
        first_seen = _as_int(row.get("first_seen"))
        with _calls_lock:
            earlier = sum(1 for k, v in _calls.items()
                          if v.get("queue") == queue_key
                          and now - v.get("last_seen", 0) <= PRIORITY_ALIVE_SECONDS
                          and v.get("first_seen", now) < first_seen)
        if earlier:
            continue
        # Somebody must be able to take the call right now, or the customer is
        # rung into a queue nobody answers.
        try:
            agents_rows, tiers, queue = cached_queue_agents(queue_key, load_queue_roster, now)
            plan = plan_for(queue, agents_rows, tiers, queue_ring_strategy(queue),
                            max(0, now - first_seen), (), now, tuple(row.get("skills") or ()))
        except Exception as e:
            log("warn", "callback not planned", id=row.get("_id"), error=str(e))
            continue
        if not plan.get("agents"):
            continue
        if start_callback(row, queue, now):
            summary["started"] += 1
    return summary


def link_return_call(callback_id, call_uuid, now):
    """The customer answered the return call and pressed 1. Their new leg is
    now the caller, standing where the original call stood: the place is the
    original first_seen, so it is at the front of its queue and everyone
    behind it stays behind it. Returns the row, or None for an unknown id."""
    row = _callbacks().find_one({"_id": callback_id})
    if not row:
        return None
    if row.get("status") in CALLBACK_OPEN_STATUSES and row.get("return_call_uuid") != call_uuid:
        _callbacks().update_one({"_id": callback_id}, {"$set": {
            "status": "answered", "return_call_uuid": call_uuid, "answered_at": int(now),
            "dial_deadline": 0, "updated_at": int(now)}})
        _forget_callbacks(row.get("queue_id"))
        log("info", "callback answered", id=callback_id, call_uuid=call_uuid)
    with _calls_lock:
        entry = _calls.setdefault(call_uuid, {"first_seen": now, "tried": {}})
        kept = _as_int(row.get("first_seen"), 0)
        if kept:
            entry["first_seen"] = min(_as_int(entry.get("first_seen"), int(now)) or int(now), kept)
        entry["callback"] = callback_id
        entry["callback_wait_before"] = _as_int(row.get("wait_so_far"), 0)
    return row


def callback_payload(entry):
    """What the switch is told about a return leg on every poll, so the call
    record can carry the wait the caller already did."""
    if not entry or not entry.get("callback"):
        return None
    return {"id": entry.get("callback"), "wait_before": _as_int(entry.get("callback_wait_before"), 0)}


def finish_callback(callback_id, agent, now):
    """An agent took the return call."""
    result = _callbacks().update_one({"_id": callback_id}, {"$set": {
        "status": "connected", "agent": agent or "", "connected_at": int(now),
        "outcome": "connected", "updated_at": int(now)}})
    row = _callbacks().find_one({"_id": callback_id}, {"queue_id": 1})
    _forget_callbacks((row or {}).get("queue_id"))
    return bool(getattr(result, "matched_count", 0))


def set_callback_outcome(callback_id, outcome, now, by=""):
    """What the return call came to without an agent: declined (the customer
    pressed 2 - done), no_input (nobody pressed anything - counts as a missed
    attempt), or cancelled (withdrawn by a supervisor)."""
    row = _callbacks().find_one({"_id": callback_id})
    if not row:
        return False
    if outcome in ("declined", "cancelled"):
        _callbacks().update_one({"_id": callback_id}, {"$set": {
            "status": outcome, "outcome": outcome, "dial_deadline": 0,
            "by": by or "", "updated_at": int(now)}})
        _forget_callbacks(row.get("queue_id"))
        log("info", "callback closed", id=callback_id, outcome=outcome)
        return True
    if outcome == "no_input":
        attempt_failed(row, now, "no_input")
        return True
    return False


def list_callbacks(queue_key):
    try:
        rows = list(_callbacks().find({"queue_id": queue_key, "status": {"$in": list(CALLBACK_OPEN_STATUSES)}}))
    except Exception as e:
        log("warn", "callbacks not listed", queue=queue_key, error=str(e))
        return []
    return sorted(rows, key=lambda r: (_as_int(r.get("first_seen")), str(r.get("_id"))))


def agents_on_duty(rows, now, wrap_default=0, for_queue=None):
    """How many people are signed in to this queue at all. (MCM_ON_DUTY_COUNT)

    The switch needs this to honour "Hold callers when no one is on duty",
    which asks whether the room is EMPTY - not whether anybody is free. So a
    person on a call, on a break, wrapping up, being offered a call, held by
    the dialer, or briefly disconnected all count: every one of them is on
    duty. Only off-duty does not.

    Somebody suspended or removed keeps their seat so a restore is exact, but
    they are never rung, so they are not on duty either.

    Deliberately separate from the count inside wait_estimate(), which answers
    a different question - how fast the line moves - and is working.
    """
    count = 0
    for row in rows or ():
        if row.get("suspended_member"):
            continue
        if duty_state(row, now, wrap_default, for_queue) != OFF_DUTY:
            count += 1
    return count


def wait_estimate(rows, ringable_now, position, now, wrap_default=0, queue_key=None, for_queue=None):
    """(position, estimated seconds) for this caller. None when it cannot be
    said honestly. Measured from this hour's callers when there are enough of
    them; modelled from handle time and people on duty otherwise."""
    if ringable_now:
        return position, 0
    on_duty = 0
    for row in rows:
        state = duty_state(row, now, wrap_default, for_queue)
        # Somebody held for a call is on duty - they are about to be busy, not
        # absent - so the estimate must keep counting them.
        if state in (AVAILABLE, WRAPPING_UP, ON_A_CALL, RESERVED):
            on_duty += 1
    if on_duty <= 0:
        return position, None
    pace = measured_seconds_per_position(queue_key, now)
    if pace is not None:
        pace = max(PACE_MIN_SECONDS_PER_POSITION, min(PACE_MAX_SECONDS_PER_POSITION, pace))
        estimate = int(round(position * pace))
        basis = "measured"
    else:
        estimate = int(round(position * average_handle_seconds(rows) / float(on_duty)))
        basis = "handle-time"
    estimate = max(0, min(MAX_ESTIMATE_SECONDS, estimate))
    log("debug", "wait estimate", queue=queue_key or "", position=position,
        basis=basis, seconds=estimate, on_duty=on_duty)
    return position, estimate


def claimed_by(entry, now):
    """The people another waiting caller is about to ring, by name."""
    queue_key = entry.get("queue")
    if not queue_key:
        return set()
    rows, tiers, queue = cached_queue_agents(queue_key, load_queue_roster, now)
    strategy = entry.get("strategy") or queue_ring_strategy(queue)
    waited = max(0.0, now - entry.get("first_seen", now))
    tried = tried_names(entry, entry.get("call_timeout", 0), now)
    # MCM_CAMPAIGN_TARGETED_V1: a campaign caller claims only the one agent it would ring.
    # MCM_INBOUND_CAMPAIGN_STRATEGY_V1: a customer who rang in claims whom the queue's strategy would ring.
    if is_targeted_queue(queue) and inbound_campaign_known(entry):
        plan = plan_for(queue, rows, tiers, strategy, waited, tried, now, entry.get("skills") or ())
        kept, _ = inbound_campaign_keep(plan.get("agents") or [], entry, entry.get("mcm_link") or {}, now)
        if not kept:
            return set()
        if plan.get("rings_together"):
            return {str(r.get("name") or "") for r in kept}
        return {str(kept[0].get("name") or "")}
    if is_targeted_queue(queue):
        picked, _ = campaign_pick(queue, rows, tiers, entry, waited, tried, now, entry.get("skills") or ())
        return {str(picked[0].get("name") or "")} if picked else set()
    plan = plan_for(queue, rows, tiers, strategy, waited, tried, now, entry.get("skills") or ())
    agents = plan.get("agents") or []
    if not agents:
        return set()
    if plan.get("rings_together"):
        return {str(r.get("name") or "") for r in agents}
    return {str(agents[0].get("name") or "")}


def apply_priority(chosen, call_uuid, priority, first_seen, now):
    """Take out of `chosen` anybody a caller who outranks this one is about to
    ring. Returns (kept, held) where held is [(name, why)]."""
    if not chosen:
        return chosen, []
    with _calls_lock:
        others = [(k, dict(v)) for k, v in _calls.items()
                  if k != call_uuid and v.get("queue")
                  and now - v.get("last_seen", 0) <= PRIORITY_ALIVE_SECONDS]
    if not others:
        return chosen, []
    held = []
    kept = list(chosen)
    for other_uuid, other in others:
        other_priority = _as_int(other.get("priority"), PRIORITY_DEFAULT)
        if other_priority > priority:
            why = "a higher-priority caller in %s" % (other.get("queue_name") or "another queue")
        elif other_priority == priority and other.get("first_seen", now) < first_seen - 1:
            why = "a caller who has waited longer in %s" % (other.get("queue_name") or "another queue")
        else:
            continue
        mine = {str(r.get("name") or "") for r in kept}
        if not mine:
            break
        try:
            claimed = claimed_by(other, now) & mine
        except Exception as e:
            log("warn", "priority check skipped", other=other_uuid, error=str(e))
            continue
        if not claimed:
            continue
        for name in list(claimed):
            held.append((name, why))
        kept = [r for r in kept if str(r.get("name") or "") not in claimed]
    return kept, held


def queue_escalation(queue):
    """(widen, step_seconds) as the queue's admin chose them.

    (True, None) when the record says nothing, which keeps the service's own
    default step; (False, None) when widening is switched off; (True, seconds)
    when it is on, with the seconds clamped to what the editor allows.
    """
    settings = queue.get("settings") if isinstance(queue, dict) else None
    block = settings.get("escalation") if isinstance(settings, dict) else None
    if not isinstance(block, dict):
        return True, None
    if block.get("enabled") is not True:
        return False, None
    seconds = _as_int(block.get("widen_after_seconds"), 0)
    if seconds <= 0:
        return True, None
    return True, max(ESCALATION_STEP_MIN, min(ESCALATION_STEP_MAX, seconds))


def decide_ring(rows, tiers, strategy, waited_seconds, already_tried=(),
                now=None, step_seconds=None, wrap_default=0, widen=True,
                ratings=None, min_rating=0,
                required_skills=(), min_stars=0, evaluation="ALL",
                caller_skills=(), requirements=None, order="best_first",
                for_queue=None):
    """Who this caller should ring right now, and why.

    A queue can widen: the first group is tried first, and a wider group is added
    if nobody picks up. People are added, never swapped out, so the first group
    keeps ringing - that is what stops a specialist queue going unanswered
    because the one expert is busy.
    """
    now = int(now if now is not None else time.time())
    step_seconds = ACD_STEP_SECONDS if step_seconds is None else step_seconds
    strategy = normalize_strategy(strategy)
    rings_together = strategy == RING_ALL

    levels = sorted({(tiers.get(r.get("name")) or {}).get("level", 0) for r in rows})
    if not levels:
        levels = [0]
    required = list(required_skills or [])
    chosen = [s for s in (caller_skills or ()) if s]
    # What the queue asks for: one row per category, or one "ladder" row
    # made from the flat list. The caller's menu choice narrows the row its
    # skill belongs to; a skill outside every row is a row of its own.
    if requirements is None:
        spec = legacy_requirement_rows(required, min_stars, evaluation)
        default_bar = max(1, min_stars)
    else:
        spec = [dict(row) for row in requirements]
        default_bar = 1
    spec = narrow_rows(spec, chosen, default_bar)
    asks = bool(spec)
    if asks and min_stars < 1:
        min_stars = 1
    # "Ladder" rows drop one notch per ring in lockstep with the tiers, so
    # the ring count is the longer of the two axes; rows with a clock of
    # their own relax on the seconds waited and add no rings. With widening
    # off, ladder rows never move.
    ladder_rows = [row for row in spec if row["relax"] == "ladder"]
    ladder_length = 1
    if widen and ladder_rows:
        ladder_length = max(len(skill_stages(row["min_stars"])) for row in ladder_rows)
    ring_count = max(len(levels), ladder_length)
    if not widen:
        # Widening is off for this queue: every tier is open from the start.
        step_index = len(levels) - 1
    elif step_seconds > 0:
        step_index = int(max(0, waited_seconds) // step_seconds)
    else:
        step_index = 0
    step_index = min(step_index, ring_count - 1)
    open_level = levels[min(step_index, len(levels) - 1)]
    for row in spec:
        row["bar"] = row_bar(row, step_index, waited_seconds, widen)
        row["relax_bar"] = row["bar"]
    # The lowest bar still asked for this round; 0 once every row has relaxed away.
    live_bars = [row["bar"] for row in spec if row["bar"] > 0]
    bar = min(live_bars) if live_bars else 0

    ringable = []
    for row in rows:
        level = (tiers.get(row.get("name")) or {}).get("level", 0)
        if level > open_level:
            continue
        if is_ringable(row, now, wrap_default, for_queue):
            ringable.append(row)

    # Only people who meet every row in force are offered, best fit first.
    # Somebody who qualifies but is busy is waited for; a row is set aside
    # only when NOBODY on the queue holds it, which is a staffing mistake and
    # not a reason to ring nobody.
    skill_note = ""
    counted_rows = rows
    waived = False
    caller_waived = False
    in_force = []
    if asks:
        counted_rows, ringable, skill_note, waived, caller_waived, in_force = apply_requirements(
            spec, rows, ringable, caller_skills)

    # The first ring may ask for a minimum rating. Only the first: the wider
    # rings exist precisely to drop a requirement when the best people cannot
    # answer. And never to the point of nobody - a bar that empties the ring is
    # ignored, and the reason says so.
    rating_note = ""
    if widen and min_rating > 0 and step_index == 0 and ringable:
        qualified = [r for r in ringable if rating_of(r, ratings) >= min_rating]
        if qualified:
            skipped = len(ringable) - len(qualified)
            if skipped:
                rating_note = " (%d rated under %d held back for the first ring)" % (skipped, min_rating)
            ringable = qualified
        else:
            rating_note = " (nobody free is rated %d or above, so the bar was waived)" % min_rating

    ordered = order_agents(ringable, strategy, tiers, now)
    if in_force and order != "fair":
        # Best fit first. The sort is stable, so the ring strategy's own
        # order still decides between two people who score the same. "fair"
        # leaves the strategy's order alone: the rows only decide who qualifies.
        ordered.sort(key=lambda r: -requirement_score(skill_stars_of(r), spec))

    # One person at a time means exactly that: somebody whose phone we have just
    # left ringing for this caller is passed over for the next attempt. Without
    # this the switch would be handed the same person again and again until the
    # caller gave up.
    skipped_as_tried = 0
    if not rings_together and already_tried:
        fresh = [r for r in ordered if r.get("name") not in already_tried]
        skipped_as_tried = len(ordered) - len(fresh)
        # Everybody has had a turn. Starting the list again is better than telling
        # the caller nobody is there, because somebody may have hung up by now.
        if fresh:
            ordered = fresh

    candidates = []
    if widen and step_seconds > 0 and step_index < ring_count - 1:
        candidates.append(int((step_index + 1) * step_seconds - waited_seconds))
    for row in spec:
        for remaining in row_next_change(row, waited_seconds):
            candidates.append(int(remaining))
    for row in counted_rows:
        remaining = seconds_until_free(row, now, wrap_default, for_queue)
        if remaining:
            candidates.append(int(remaining))
    candidates = [c for c in candidates if c and c > 0]
    changes_in = min(candidates) if candidates else None

    return {
        "agents": ordered,
        "rings_together": rings_together,
        "step": step_index + 1,
        "steps": ring_count,
        "changes_in_seconds": changes_in,
        "reason": explain(counted_rows, ordered, strategy, step_index, ring_count,
                          skipped_as_tried, now, wrap_default, for_queue) + skill_note + rating_note,
        # For the call record: what was asked, at what bar, in which round.
        "routing": dict({
            "round": step_index + 1,
            "rounds": ring_count,
            "skills": skill_names_list(
                [s for row in spec if not row.get("caller") for s in row["original"]], rows),
            "caller": skill_names_list(list(caller_skills or []), rows),
            "bar": int(bar) if asks else 0,
            "dropped": bool(asks and bar <= 0),
            "waived": bool(waived),
            "caller_waived": bool(caller_waived),
        }, **({"rows": [{
            "category": row.get("category_name") or "",
            "skills": skill_names_list(row["original"], rows),
            "bar": int(row["relax_bar"]),
            "state": row.get("state") or "",
            "caller": bool(row.get("caller")),
        } for row in spec]} if asks else {})),
    }


def explain(rows, ordered, strategy, step_index, step_count, skipped_as_tried, now,
            wrap_default=0, for_queue=None):
    """Say in plain words why the list looks like this, so somebody reading the
    log can see what the queue did without reading the code."""
    if ordered:
        names = [str(r.get("name") or "someone") for r in ordered]
        who = ", ".join(names[:4]) + ("" if len(names) <= 4 else " and %d more" % (len(names) - 4))
        how = ("Ringing %d together" % len(ordered)) if strategy == RING_ALL else "Trying one at a time, in this order"
        prefix = "Round %d of %d: " % (step_index + 1, step_count) if step_count > 1 else ""
        tail = " (%d already tried on this call)" % skipped_as_tried if skipped_as_tried else ""
        return "%s%s: %s.%s" % (prefix, how, who, tail)
    if not rows:
        return "Nobody is in this queue at all."
    states = [duty_state(r, now, wrap_default, for_queue) for r in rows]
    wrapping = states.count(WRAPPING_UP)
    on_call = states.count(ON_A_CALL)
    on_break = states.count(BUSY)
    signed_out = states.count(OFF_DUTY)
    disconnected = states.count(DISCONNECTED)
    offered = states.count(OFFERED)
    reserved = states.count(RESERVED)
    missed = sum(1 for r in rows if missed_too_many(r, now))
    parts = [text for text in (
        "%d finishing notes" % wrapping if wrapping else "",
        "%d on a call" % on_call if on_call else "",
        "%d being offered a call" % offered if offered else "",
        "%d held for a call the dialer is placing" % reserved if reserved else "",
        "%d on a break" % on_break if on_break else "",
        "%d disconnected" % disconnected if disconnected else "",
        "%d signed out" % signed_out if signed_out else "",
        "%d passed over for missed calls" % missed if missed else "",
    ) if text]
    if not parts:
        return "Nobody in this queue can take the call right now."
    return "Nobody can take it right now - " + ", ".join(parts) + "."


# ---------------------------------------------------------------------------
# Short-lived memory
# ---------------------------------------------------------------------------

_agent_cache = {}
_cache_lock = threading.Lock()

_calls = {}
_calls_lock = threading.Lock()


def cached_queue_agents(queue_key, loader, now=None):
    now = now if now is not None else time.time()
    with _cache_lock:
        hit = _agent_cache.get(queue_key)
        if hit and hit[0] > now:
            return hit[1]
    answer = loader(queue_key)
    with _cache_lock:
        _agent_cache[queue_key] = (now + AGENT_CACHE_SECONDS, answer)
        if len(_agent_cache) > 2000:
            for key in [k for k, v in _agent_cache.items() if v[0] <= now]:
                _agent_cache.pop(key, None)
    return answer


def call_memory(call_uuid, now=None):
    """What we already know about this caller: when they joined, and whose phone we
    have already left ringing for them."""
    now = now if now is not None else time.time()
    if not call_uuid or call_uuid == "unknown":
        return {"first_seen": now, "tried": {}}
    with _calls_lock:
        entry = _calls.get(call_uuid)
        if entry is None:
            entry = {"first_seen": now, "tried": {}}
            _calls[call_uuid] = entry
        return entry


def remember_offer(call_uuid, names, now=None):
    now = now if now is not None else time.time()
    if not call_uuid or call_uuid == "unknown" or not names:
        return
    with _calls_lock:
        entry = _calls.setdefault(call_uuid, {"first_seen": now, "tried": {}})
        for name in names:
            entry["tried"][name] = now


def prune_calls(now=None):
    """Forget callers who are long gone. Memory has to stay flat on a service that
    is never restarted."""
    now = now if now is not None else time.time()
    with _calls_lock:
        stale = [k for k, v in _calls.items() if now - v.get("first_seen", now) > CALL_MEMORY_SECONDS]
        for key in stale:
            _calls.pop(key, None)
        if len(_calls) > CALL_MEMORY_MAX:
            oldest = sorted(_calls.items(), key=lambda kv: kv[1].get("first_seen", 0))
            for key, _ in oldest[: len(_calls) - CALL_MEMORY_MAX]:
                _calls.pop(key, None)
    return len(stale)


def tried_names(entry, call_timeout, now=None):
    """Whose phone we have left ringing for this caller recently enough that trying
    them again would just repeat the same wait."""
    now = now if now is not None else time.time()
    window = max(float(call_timeout or 0), 10.0) * 2
    return {name for name, when in (entry.get("tried") or {}).items() if now - when <= window}


# ---------------------------------------------------------------------------
# Putting a queue together with the people in it
# ---------------------------------------------------------------------------

def queue_identifiers(queue_key, queue_row):
    """Every name this queue is known by, because the switch may send any of them:
    its own reference, its extension, or the extension and company together."""
    idents = []
    key = (queue_key or "").strip()
    if key:
        idents.append(key)
    if queue_row:
        for value in (queue_row.get("_id"), queue_row.get("extension"), queue_row.get("name")):
            value = str(value or "").strip()
            if value and value not in idents:
                idents.append(value)
        extension = str(queue_row.get("extension") or "").strip()
        domain = str(queue_row.get("domain") or "").strip()
        if extension and domain:
            joined = "%s@%s" % (extension, domain)
            if joined not in idents:
                idents.append(joined)
    return idents


def load_queue_roster(queue_key):
    """Everyone in a queue, the queue's own settings, and the order they sit in.

    The direct link from a person to their queue is tried first because it is the
    one that always exists and is the one the database is indexed for. The
    separate running-order records are used where they exist and skipped where
    they do not.
    """
    queue_row = load_queue(queue_key)
    idents = queue_identifiers(queue_key, queue_row)

    queue_id = (queue_row or {}).get("_id") or queue_key
    rows = load_agents(queue_id=queue_id)

    tiers = load_tiers(idents)
    if not rows and tiers:
        rows = load_agents(names=sorted(tiers.keys()))
    return rows, tiers, (queue_row or {})


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------

# MCM_CAMPAIGN_TARGETED_V1 (15 Oct 2026): a campaign lead rings only the agent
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


# MCM_INBOUND_CAMPAIGN_STRATEGY_V1 (21 Oct 2026): a customer who rings IN to a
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


def campaign_targeted(queue, rows, tiers, decision, call_uuid, entry, query, waited, tried, now, caller_skills=()):
    """Replace the queue's decision for a campaign caller with ONE agent."""
    if not is_targeted_queue(queue):
        return
    try:
        link = campaign_call_link(call_uuid, entry, query)
        # MCM_INBOUND_CAMPAIGN_STRATEGY_V1: a customer who rang in follows the queue's ring strategy.
        if inbound_campaign_caller(call_uuid, entry, link):
            inbound_campaign_decide(queue, decision, call_uuid, entry, link, waited, now)
            return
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


EMPTY_ANSWER = {"agents": []}

AGENT_ACTIONS = (
    "state", "status", "call-end", "call-start", "call-complete",
    "wrapup-start", "no-answer", "handled",
    # The person's own say in their wrap-up (patch_wrapup_modes.py).
    "wrapup-end", "wrapup-request",
)


def wrap_mode_for(queue_id):
    """The wrap-up rule of the queue a report names, or "" (unset, unknown,
    or unreadable - all of which mean the timer alone, as before)."""
    if not queue_id:
        return ""
    try:
        return queue_wrap_mode(load_queue(queue_id))
    except Exception as e:
        log("warn", "wrap-up rule not read, using the timer alone", queue=queue_id, error=str(e))
        return ""


class QueueAgentHandler(BaseHTTPRequestHandler):
    server_version = "queue-agent-service"
    protocol_version = "HTTP/1.1"

    # -- plumbing ----------------------------------------------------------

    def log_message(self, fmt, *args):
        pass

    def _send(self, payload, code=200):
        body = json.dumps(payload, default=str).encode("utf-8")
        try:
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except Exception as e:
            log("error", "failed to write response", error=str(e))

    def _body(self):
        try:
            length = int(self.headers.get("Content-Length", 0) or 0)
        except ValueError:
            return {}
        if length <= 0:
            return {}
        try:
            raw = self.rfile.read(length).decode("utf-8", "replace")
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}

    def _authorised(self):
        if not AUTH_TOKENS:
            return True
        header = self.headers.get("Authorization", "")
        token = header[7:].strip() if header.lower().startswith("bearer ") else header.strip()
        return token in AUTH_TOKENS

    # -- routing -----------------------------------------------------------

    def do_GET(self):
        self._handle("GET")

    def do_POST(self):
        self._handle("POST")

    def do_PUT(self):
        self._handle("PUT")

    def _handle(self, method):
        """One way in and out for every request.

        Everything is wrapped, because the caller on the other end of this is a
        person on hold. A mistake in here must cost them a moment of hold music,
        never their call.
        """
        try:
            parsed = urlparse(self.path)
            path = parsed.path.rstrip("/") or "/"
            query = parse_qs(parsed.query)

            if path in ("/health", "/liveness", "/api/callcenter/health"):
                self._send({"status": "ok"})
                return

            if not self._authorised():
                # Still a shaped answer: the switch cannot read a refusal, and a
                # refusal it cannot read would sound to a caller like a dead line.
                log("warn", "rejected an unauthorised request", path=path)
                self._send(EMPTY_ANSWER, 401)
                return

            match = re.match(r'^/api/callcenter/queues/(.+)/agents$', path)
            if match and method == "GET":
                self._queue_agents(unquote(match.group(1)), query)
                return

            # MCM_CAMPAIGN_DELIVERY_V1: who this queue would ring right now (read only).
            match = re.match(r'^/api/callcenter/queues/(.+)/deliverable$', path)
            if match and method == "GET":
                self._send(deliverable_view(unquote(match.group(1))))
                return

            match = re.match(r'^/api/callcenter/queues/(.+)/callbacks$', path)
            if match and method == "POST":
                self._create_callback(unquote(match.group(1)))
                return
            if match and method == "GET":
                self._list_callbacks(unquote(match.group(1)))
                return

            match = re.match(r'^/api/callcenter/callbacks/([^/]+)/outcome$', path)
            if match and method == "POST":
                self._callback_outcome(unquote(match.group(1)))
                return

            match = re.match(r'^/api/callcenter/agents/([^/]+)$', path)
            if match:
                tail = unquote(match.group(1))
                if tail in AGENT_ACTIONS:
                    self._agent_action(tail, method)
                    return
                if method == "GET":
                    self._agent_detail(tail)
                    return

            self._send({"error": "not found", "agents": []}, 404)
        except Exception as e:
            log("error", "unhandled request failure", path=self.path, error=str(e))
            # Deliberately a normal, empty answer. The switch reads this as "nobody
            # is free just now" and keeps the caller waiting, which is exactly what
            # should happen while something here is broken.
            self._send(EMPTY_ANSWER)

    # -- the endpoint the switch asks on every poll ------------------------

    def _queue_agents(self, queue_key, query):
        started = time.time()
        now = int(started)
        strategy = (query.get("strategy") or [""])[0]
        call_uuid = (query.get("call_uuid") or [""])[0]
        call_timeout = _as_int((query.get("call_timeout") or ["0"])[0], 0)

        entry = call_memory(call_uuid, started)
        # The customer's return call: it stands where the original call stood.
        callback_id = (query.get("callback") or [""])[0].strip()
        if callback_id and call_uuid and call_uuid != "unknown":
            try:
                link_return_call(callback_id, call_uuid, started)
            except Exception as e:
                log("warn", "return call not linked", callback=callback_id, error=str(e))
        waited = max(0.0, started - entry.get("first_seen", started))

        try:
            rows, tiers, queue = cached_queue_agents(queue_key, load_queue_roster, started)
        except Exception as e:
            log("error", "could not read the queue", queue=queue_key, error=str(e))
            rows, tiers, queue = [], {}, {}

        # The switch normally says how the queue should ring. When it does not,
        # the queue's own saved setting is used rather than a guess.
        if not (strategy or "").strip():
            strategy = queue_ring_strategy(queue)

        # What the caller chose on the menu (cc_selected_skill), if anything.
        caller_skills = [s.strip() for s in (query.get("skill") or [""])[0].split(",") if s.strip()]
        priority = queue_priority(queue)
        # What the priority check needs to know about this caller while they
        # keep polling: which queue, at what priority, and how they would ring.
        if call_uuid and call_uuid != "unknown":
            with _calls_lock:
                entry.update({
                    "queue": queue_key, "queue_name": str((queue or {}).get("name") or queue_key),
                    "priority": priority, "strategy": strategy, "call_timeout": call_timeout,
                    "skills": list(caller_skills), "last_seen": now,
                })
        tried = tried_names(entry, call_timeout, started)
        decision = plan_for(queue, rows, tiers, strategy, waited, tried, now, caller_skills)
        # MCM_CAMPAIGN_TARGETED_V1: a campaign caller rings ONE agent - the one dialled for it.
        campaign_targeted(queue, rows, tiers, decision, call_uuid, entry, query, waited, tried, now, caller_skills)
        chosen = decision["agents"]

        # Somebody a higher-priority (or longer-waiting) caller is about to
        # ring is kept for them; this caller is told to ask again shortly.
        chosen, held = apply_priority(chosen, call_uuid, priority, entry.get("first_seen", now), now)
        if held:
            decision["agents"] = chosen
            note = "; ".join("%s held for %s" % (name.split("@")[0], why) for name, why in held[:3])
            decision["reason"] = (decision["reason"] + " (" + note + ")") if chosen else ("Waiting: " + note + ".")
            nxt = decision.get("changes_in_seconds")
            decision["changes_in_seconds"] = PRIORITY_RETRY_SECONDS if not nxt else min(nxt, PRIORITY_RETRY_SECONDS)

        # A repeat caller goes back to whoever they spoke to last - if the queue
        # asks for it, and only if that person is free and has not already been
        # rung for this call. One attempt, alone; then normal routing.
        caller = (query.get("caller") or [""])[0]
        mode, window_seconds = queue_last_agent_setting(queue)
        if mode and caller and chosen:
            _, queue_domain = split_agent_name(queue_key)
            queue_domain = queue_domain or str(queue.get("domain") or "")
            preferred = last_agent_for(queue_domain, (queue or {}).get("_id") or queue_key,
                                       caller, mode, window_seconds, now)
            if preferred and preferred not in tried:
                match = [r for r in chosen if r.get("name") == preferred]
                if match:
                    chosen = match
                    decision["agents"] = match
                    decision["rings_together"] = False
                    decision["reason"] = ("Ringing %s first: they took this caller's last call. " % preferred) + decision["reason"]

        # Only the people actually about to be rung are remembered as tried. When
        # they all ring together there is no next one to move on to, so nothing is
        # written down and the same group is offered again next time.
        if not decision["rings_together"] and chosen:
            offered_name = chosen[0].get("name")
            # Whether this is a NEW offer, or the same caller polling again for
            # the agent who is already ringing. Checked before remember_offer,
            # because that is what records it.
            is_new_offer = bool(offered_name) and offered_name not in (entry.get("tried") or {})
            remember_offer(call_uuid, [offered_name], started)

            # Rotation is only possible if taking a turn is written down. Without
            # this, round-robin sorts every agent on a last_offered_call of 0,
            # ties, falls back to the configured order, and rings the first
            # person every time - which is top-down wearing a different name.
            if is_new_offer:
                try:
                    update_agent(
                        offered_name,
                        str((queue or {}).get("_id") or queue_key or ""),
                        {"last_offered_call": now},
                    )
                    # The roster is cached for a couple of seconds. Left alone,
                    # the very next poll would sort on the figure this just
                    # replaced and could pick the same person again.
                    with _cache_lock:
                        _agent_cache.clear()
                except Exception as e:
                    # Never worth failing a routing decision over. The caller is
                    # on hold; a missed stamp costs one turn of the rotation.
                    log("warn", "could not record the offer", agent=offered_name, error=str(e))

        # What this queue was told to do when nobody picks up. Saved by the
        # product all along and read by nothing until now, so a caller waited a
        # hardcoded sixty seconds and was then hung up on whatever the queue said.
        #
        # Sent on every answer rather than only when the list is empty: the
        # switch has to know how long to wait BEFORE it starts waiting, and it
        # asks this service once at the start of the call.
        exit_to = queue_exit(queue)

        # How long this caller is likely to wait, for the switch to announce.
        position_now = callers_ahead(queue_key, call_uuid, entry.get("first_seen", now), now) + 1
        if call_uuid and call_uuid != "unknown":
            with _calls_lock:
                entry.setdefault("position_at_join", position_now)
                if chosen and not entry.get("paced") and not entry.get("callback"):
                    # The first time this caller is handed somebody: what their
                    # wait cost per place in the line is one sample of the
                    # queue's pace, for the next caller's estimate.
                    entry["paced"] = True
                    record_pace(queue_key, entry.get("position_at_join", position_now), waited, now)
        position, estimated = wait_estimate(
            rows, bool(chosen), position_now,
            now, queue_wrap_seconds(queue), queue_key=queue_key,
            for_queue=queue_identifiers(queue_key, queue))

        payload = {
            "agents": [agent_payload(r) for r in chosen],
            "queue_timeout": queue_timeout_seconds(queue),
            "max_callers": max_callers(queue),
            # MCM_ON_DUTY_COUNT: how many people are signed in to this queue at
            # all, busy ones included. The script uses it for "Hold callers when
            # no one is on duty" and for nothing else; an empty `agents` list
            # above still means only "nobody is free this second".
            "on_duty": agents_on_duty(rows, now, queue_wrap_seconds(queue),
                                      queue_identifiers(queue_key, queue)),
            "exit": exit_to,
            "queue": queue_key,
            "strategy": normalize_strategy(strategy),
            "rings_together": decision["rings_together"],
            "step": decision["step"],
            "steps": decision["steps"],
            "count": len(chosen),
            "changes_in_seconds": decision["changes_in_seconds"],
            "reason": decision["reason"],
            "position": position,
            "estimated_wait_seconds": estimated,
            "callback": callback_payload(entry),
            "routing": dict(decision.get("routing") or {}, held=len(held), priority=priority),
        }
        log("info", "queue lookup",
            queue=queue_key, strategy=payload["strategy"], call_uuid=call_uuid,
            caller_skill=",".join(caller_skills) if caller_skills else "",
            priority=priority, held=len(held),
            waited=int(waited), in_queue=len(rows), offered=len(chosen),
            ms=int((time.time() - started) * 1000), reason=payload["reason"])
        self._send(payload)

    # -- bookkeeping endpoints --------------------------------------------

    def _agent_action(self, action, method):
        """Everything the event manager tells us about a person: they went on a
        call, they came off one, they are writing up notes, they missed a call.

        These keep the picture of who is free honest between calls. They answer
        the same way whatever happens, because the sender does not act on the
        reply and must never be left waiting on it.
        """
        body = self._body()
        now = int(time.time())
        extension = strip_device_suffix(str(body.get("extension") or "").strip())
        domain = str(body.get("domain") or "").strip()
        queue_id = str(body.get("queue_id") or "").strip()
        name = "%s@%s" % (extension, domain) if extension and domain else ""

        if not name:
            # The switch's own missed-call report arrives with nothing in it: the
            # helper it uses to make web requests quietly drops the details. There
            # is nothing to record, and saying so is more useful than failing.
            log("warn", "agent update with nobody named", action=action, method=method)
            self._send({"ok": True, "recorded": False,
                        "reason": "no extension and domain were sent, so there was nobody to record this against"})
            return

        assignments = {"last_status_change": now}
        increments = {}

        if action == "state":
            state = str(body.get("state") or "").strip()
            if state:
                assignments["state"] = state
                if state.lower() in RINGING_STATES:
                    note_ring_started(name, queue_id, body.get("call_uuid"),
                                      body.get("ring_seconds"), now)
                else:
                    note_ring_ended(name, now)
        elif action == "status":
            status = str(body.get("status") or "").strip()
            state = str(body.get("state") or "").strip()
            if status:
                assignments["status"] = status
            if state:
                assignments["state"] = state
        elif action == "call-start":
            # B7 13 Sep: an agent held for a campaign call is not free for anybody else
            # They are with a caller now, so no hold on them means anything.
            # The engine releases its own at the bridge; this covers the day
            # that event is lost on the way.
            forget_hold(name)
            assignments["last_bridge_start"] = now
            # Answering clears the run of missed calls. Without this, a person who
            # stepped away for one afternoon would be passed over for good.
            assignments["no_answer_count"] = 0
            increments["calls_answered"] = 1
            # A new call: whatever rule the last wrap-up ran under is over.
            assignments["wrap_mode"] = ""
        elif action == "wrapup-end":
            # The person says they are done writing up this call.
            assignments["wrapup_ended_at"] = now
        elif action == "wrapup-request":
            # The person asks for wrap-up time (AGENT_REQUESTED queues).
            assignments["wrapup_requested_at"] = now
        elif action == "call-end":
            assignments["last_bridge_end"] = now
            talk = _as_int(body.get("talk_time_seconds"))
            if talk > 0:
                increments["talk_time"] = talk
        elif action == "call-complete":
            assignments["last_bridge_end"] = now
        elif action == "wrapup-start":
            wrap = _as_int(body.get("wrapup_duration"))
            assignments["last_bridge_end"] = now
            if wrap > 0:
                assignments["wrap_up_time"] = wrap
            # The rule this wrap-up runs under, read now so a queue edit made
            # mid-wrap-up cannot change the rules on a person part-way through.
            assignments["wrap_mode"] = wrap_mode_for(queue_id)
        elif action == "no-answer":
            assignments["last_offered_call"] = now
            increments["no_answer_count"] = 1
        elif action == "handled":
            # The switch's own report: this person took this caller's call and
            # spoke for this long. The only place talk time is ever added, so
            # the event manager's call-end (which carries none) cannot double it.
            talk = _as_int(body.get("talk_time_seconds"))
            if talk > 0:
                increments["talk_time"] = talk
            # The switch reports this before the event manager's wrapup-start
            # arrives; both carry the same rule, so the row has it either way.
            assignments["wrap_mode"] = wrap_mode_for(queue_id)
            remember_last_agent(domain, queue_id, body.get("caller_number"), name, now)
            callback_id = str(body.get("callback_id") or "").strip()
            if callback_id:
                try:
                    finish_callback(callback_id, name, now)
                except Exception as e:
                    log("warn", "callback not marked connected", callback=callback_id, error=str(e))

        if action != "state":
            # They answered, the call ended, they missed it, their status
            # changed: whichever it is, the ring noted for them is over.
            note_ring_ended(name, now)

        history = None
        if action in ("call-end", "call-complete", "handled"):
            # A duty change asked for during the call (campaign-api parked it as
            # pending_duty) takes effect now that the call is over.
            try:
                parked = find_one_doc(AGENTS, {"name": name}, {"pending_duty": 1, "user_detail": 1})
            except Exception as e:
                parked = None
                log("warn", "pending duty not read", agent=name, error=str(e))
            pending = (parked or {}).get("pending_duty")
            if isinstance(pending, dict) and pending.get("status"):
                assignments["status"] = str(pending.get("status"))
                assignments["state"] = str(pending.get("state") or "")
                assignments["break_reason"] = ({"id": pending.get("reason_id") or "", "name": pending.get("reason") or ""}
                                               if str(pending.get("status")).lower() == "on break" else None)
                assignments["pending_duty"] = None
                detail = _as_json((parked or {}).get("user_detail")) or {}
                history = {"reason": pending.get("reason") or "", "reason_id": pending.get("reason_id") or "",
                           "source": pending.get("source") or "system", "by_user_uuid": pending.get("by_user_uuid") or "",
                           "user_uuid": str(detail.get("user_uuid") or "")}
                log("info", "pending duty applied", agent=name, status=assignments["status"])
        # history is passed only when there is one, so the older four-argument
        # shape (and anything that stubs it) keeps working.
        recorded = update_agent(name, queue_id, assignments, increments, **({"history": history} if history else {}))
        if history is not None:
            # The parked change is the person's, not this queue's: their other
            # queue rows carry the same pending_duty and flip with it, or the
            # other queues keep ringing somebody on lunch and the duty list
            # says "next: Lunch" for ever. One history row (above) is enough.
            spread = {k: assignments[k] for k in ("status", "state", "break_reason", "pending_duty", "last_status_change")
                      if k in assignments}
            try:
                get_database()[AGENTS].update_many({"name": name, "pending_duty": {"$ne": None}}, {"$set": spread})
            except Exception as e:
                log("warn", "pending duty not applied to the other queues", agent=name, error=str(e))
        # The answer just changed for this queue, so the short-lived copy is dropped
        # rather than left to go stale for a couple of seconds.
        with _cache_lock:
            _agent_cache.clear()
        log("info", "agent update", action=action, agent=name, queue=queue_id, recorded=recorded)
        self._send({"ok": True, "recorded": recorded, "agent": name, "action": action})

    # -- in-queue callbacks -----------------------------------------------

    def _create_callback(self, queue_key):
        """The switch says a waiting caller pressed the key and gave a number."""
        body = self._body()
        now = time.time()
        try:
            row, note = create_callback(queue_key, body, now)
        except Exception as e:
            log("error", "callback not recorded", queue=queue_key, error=str(e))
            self._send({"ok": False, "reason": "not recorded"})
            return
        if not row:
            self._send({"ok": False, "reason": note})
            return
        ahead = callbacks_ahead(queue_key, _as_int(row.get("first_seen")), now)
        with _calls_lock:
            ahead += sum(1 for k, v in _calls.items()
                         if v.get("queue") == queue_key and k != str(body.get("call_uuid") or "")
                         and now - v.get("last_seen", 0) <= PRIORITY_ALIVE_SECONDS
                         and v.get("first_seen", now) < _as_int(row.get("first_seen")))
        self._send({"ok": True, "id": str(row.get("_id")), "duplicate": note == "duplicate",
                    "position": ahead + 1, "status": row.get("status")})

    def _list_callbacks(self, queue_key):
        rows = list_callbacks(queue_key)
        self._send({"queue": queue_key, "count": len(rows), "callbacks": rows})

    def _callback_outcome(self, callback_id):
        body = self._body()
        outcome = str(body.get("outcome") or "").strip().lower()
        try:
            done = set_callback_outcome(callback_id, outcome, time.time(), by=str(body.get("by") or ""))
        except Exception as e:
            log("error", "callback outcome not recorded", callback=callback_id, error=str(e))
            done = False
        self._send({"ok": bool(done), "id": callback_id, "outcome": outcome})

    def _agent_detail(self, agent_name):
        """One person's record, used to put a real name on screen instead of an
        extension number."""
        row = load_agent_by_name(agent_name)
        if not row:
            self._send({"error": "agent not found"}, 404)
            return
        payload = agent_payload(row)
        # B7 13 Sep: an agent held for a campaign call is not free for anybody else
        # Say plainly that somebody is held, rather than showing "Available"
        # to a supervisor whose next question is why nobody is ringing them.
        hold = held_agent_names().get(str(row.get("name") or "").strip())
        if hold:
            payload["duty"] = RESERVED
            payload["reserved_for"] = {
                "campaign": str(hold.get("campaign_name") or hold.get("campaign_id") or ""),
                "queue": str(hold.get("queue_id") or ""),
                "call": str(hold.get("call_id") or ""),
                "until": _as_int(hold.get("expires_at")),
            }
        self._send(payload)


# ---------------------------------------------------------------------------
# Start-up
# ---------------------------------------------------------------------------

class _V6Server(ThreadingHTTPServer):
    address_family = socket.AF_INET6


def _housekeeping():
    while True:
        time.sleep(300)
        try:
            removed = prune_calls()
            if removed:
                log("debug", "forgot finished calls", removed=removed)
        except Exception as e:
            log("error", "housekeeping failed", error=str(e))


def _callback_scheduler():
    """Every few seconds: is it anybody's turn to be called back?"""
    while True:
        time.sleep(CALLBACK_SCAN_SECONDS)
        try:
            sweep_callbacks(time.time())
        except Exception as e:
            log("error", "callback sweep failed", error=str(e))


def main():
    host, port = LISTEN_ADDR.rsplit(":", 1)
    host = host if host and host != "localhost" else "127.0.0.1"
    port = int(port)

    # Both of these are wrong-but-survivable on purpose. Refusing to start would
    # leave the port dead, which is the exact problem this service exists to fix.
    # Started and answering "nobody is free" is the better of the two failures,
    # and it says so loudly in the log every time it is asked.
    if MongoClient is None:
        log("error", "the MongoDB driver is missing - install python3-pymongo. "
                     "Until then every queue will be answered as nobody free")
    if not MONGODB_URI:
        log("error", "MONGODB_URI is not set - every queue will be answered as nobody free")

    try:
        database = get_database()
        database.command("ping")
        log("info", "MongoDB connection verified OK", database=MONGODB_DATABASE,
            queues=database[QUEUES].estimated_document_count(),
            agents=database[AGENTS].estimated_document_count())
    except Exception as e:
        log("error", "MongoDB connection failed at start-up", error=str(e))

    threading.Thread(target=_housekeeping, daemon=True).start()
    threading.Thread(target=_callback_scheduler, daemon=True).start()
    log("info", "callback scheduler started", dispatch=CALLBACK_DISPATCH,
        every=CALLBACK_SCAN_SECONDS, subject=CALLBACK_ORIGINATE_SUBJECT)

    servers = []
    primary = ThreadingHTTPServer((host, port), QueueAgentHandler)
    primary.daemon_threads = True
    servers.append(primary)
    log("info", "queue agent service listening", address="%s:%d" % (host, port))

    if LISTEN_HOST6:
        try:
            secondary = _V6Server((LISTEN_HOST6, port), QueueAgentHandler)
            secondary.daemon_threads = True
            servers.append(secondary)
            log("info", "queue agent service listening", address="[%s]:%d" % (LISTEN_HOST6, port))
        except Exception as e:
            log("warn", "could not also listen on the IPv6 loopback", error=str(e))

    for server in servers[1:]:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    servers[0].serve_forever()


if __name__ == "__main__":
    main()
