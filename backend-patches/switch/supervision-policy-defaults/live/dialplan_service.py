import urllib.parse
#!/usr/bin/env python3
"""FreeSWITCH Dialplan Service - handles xml_curl dialplan lookups against MySQL."""

import os
import re
import json
import hashlib
import math  # MCM_C14_SWITCH_POLICY_PARITY: the PIN clamp floors a float the way the server does.
import datetime
try:
    from zoneinfo import ZoneInfo
except ImportError:
    ZoneInfo = None
import socket
import time
import threading
import random  # MCM_RING_ROTATION: the Random ring strategy, which was not random
from http.server import HTTPServer, BaseHTTPRequestHandler
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import parse_qs
import pymysql
import pymysql.cursors
from channel_limit import limit_actions
from queue_media import queue_audio_actions, queue_closed_route, fetch_greeting, safe_name
# MCM_C13_ROUTING_OPTIONS: open and closed as two routing configurations.
from routing_options import read_routing_options, resolve_routing
from person_endpoints import person_endpoints, render_bridge, describe as describe_endpoints
from toll_fraud import high_risk_refusal, international_limit_actions
from consent_notice import notice_scope, should_play_notice
from voicemail_inbox import unread_messages, inbox_actions
from call_waiting import person_on_call, on_call_extensions, esl_api  # call waiting (10 Sep 2026); esl_api for park pickup (15 Sep)
from mwi import (mailbox_accounts, handset_logins, sweep_counts, unread_count,
                 account_parts, query_account, push as mwi_push,
                 ESL_HOST, ESL_PORT, ESL_PASSWORD)

LISTEN_ADDR = os.environ.get("HTTP_LISTEN_ADDR", "localhost:9000")
BASE_DOMAIN = os.environ.get("BASE_DOMAIN", "mycountrymobile.com")
MYSQL_DSN = os.environ.get("MYSQL_DSN", "")
DATABASE_PREFIX = os.environ.get("DATABASE_PREFIX", "mcm_")

# What a person dials to hear their own messages, and what the Message key on
# every provisioned handset is pointed at. *97 is the long-standing convention.
VOICEMAIL_CODE = "*97"
VOICEMAIL_PIN_PEPPER_FILE = os.environ.get(
    "VOICEMAIL_PIN_PEPPER_FILE", "/etc/freeswitch/.voicemail-pin-pepper")
LOG_LEVEL = os.environ.get("LOG_LEVEL", "info")
SERVER_IP = os.environ.get("SERVER_IP", "104.194.8.181")

# transfer_context: a transferred call is routed, not dropped
#
# The context FreeSWITCH moves a transferred leg into. This service does not
# choose the name: it is `force_transfer_context` in /etc/freeswitch/vars.xml,
# and the two must say the same thing. If that file is ever changed, change
# this with it - a transfer landing in a context nothing answers for is a
# dropped call, not a misrouted one.
TRANSFER_CONTEXT = "xfer"

NOT_FOUND_TPL = """<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<document type="freeswitch/xml">
  <section name="result">
    <result status="not found" />
  </section>
</document>"""

def log(level, msg, **kwargs):
    if level == "debug" and LOG_LEVEL != "debug":
        return
    ts = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    entry = {"level": level, "@timestamp": ts, "msg": msg}
    entry.update(kwargs)
    print(json.dumps(entry), flush=True)


def parse_dsn(dsn):
    m = re.match(r'^(\w+):(.+)@tcp\(([^)]+)\)/([^?]+)(\?.*)?$', dsn)
    if not m:
        raise ValueError(f"Cannot parse DSN: {dsn}")
    host_port = m.group(3)
    host, port = host_port.rsplit(":", 1) if ":" in host_port else (host_port, "3306")
    params = m.group(5) or ""
    use_ssl = "tls" in params
    return {
        "user": m.group(1),
        "password": m.group(2),
        "host": host,
        "port": int(port),
        "database": m.group(4),
        "use_ssl": use_ssl,
    }


DB_CONFIG = None
# One connection PER WORKER THREAD, opened once and reused; never shared
# between threads (see db_kwargs: two threads on one connection interleave
# result sets in the middle of a live call's dialplan). The worker pool is
# bounded, so this is exactly DIALPLAN_WORKERS connections, not one per call.
_db_local = threading.local()
DIALPLAN_WORKERS = max(1, int(os.environ.get("DIALPLAN_WORKERS", "12")))

def db_kwargs():
    """How this service connects. Shared by the dialplan's own connection and
    by the message-waiting watcher, which must have one of its own: a pymysql
    connection used from two threads at once interleaves two result sets, and
    the damage would land in the middle of a live call's dialplan answer."""
    global DB_CONFIG
    if DB_CONFIG is None:
        DB_CONFIG = parse_dsn(MYSQL_DSN)
    kwargs = {
        "host": DB_CONFIG["host"],
        "port": DB_CONFIG["port"],
        "user": DB_CONFIG["user"],
        "password": DB_CONFIG["password"],
        "database": DB_CONFIG["database"],
        "connect_timeout": 5,
        "cursorclass": pymysql.cursors.DictCursor,
        # Without this the connection is pinned to one snapshot for its entire
        # life. This service holds a single connection open for weeks, so it
        # would answer every lookup from the database as it looked when the
        # process started: a number bought this morning is invisible, and a
        # calling restriction saved this afternoon refuses nothing. Nothing here
        # writes, so there is no transaction worth keeping open.
        "autocommit": True,
    }
    if DB_CONFIG["use_ssl"]:
        import ssl as _ssl
        ctx = _ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = _ssl.CERT_NONE
        kwargs["ssl"] = ctx
    return kwargs


def get_db():
    """This worker thread's own connection, opened on first use and kept alive."""
    conn = getattr(_db_local, "conn", None)
    if conn is not None:
        try:
            conn.ping(reconnect=True)
            return conn
        except Exception:
            _db_local.conn = None
    conn = pymysql.connect(**db_kwargs())
    _db_local.conn = conn
    return conn


def domain_to_dbname(domain):
    domain_part = domain.replace(f".{BASE_DOMAIN}", "")
    return f"{DATABASE_PREFIX}{domain_part}"


def strip_suffix(username):
    # _p<n> is a desk phone's own login (8 Sep 2026): "1000_p2" is extension 1000
    return re.sub(r'_(web|mobile|pstn|p\d{1,3})$', '', username)


def lookup_user(domain, username):
    username = strip_suffix(username)
    db_name = domain_to_dbname(domain)
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT u.uuid, u.extension, u.first_name, u.last_name,
                       u.caller_id, u.company_uuid, u.site_uuid,
                       CONCAT(u.first_name, ' ', u.last_name) AS name
                FROM users u
                JOIN companies c ON c.uuid = u.company_uuid
                WHERE c.db_name = %s AND u.extension = %s AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
                LIMIT 1
            """, (db_name, username))
            row = cur.fetchone()
        return row
    except Exception as e:
        log("error", f"user lookup error: {e}")
        return None


def room_phone_user(domain, username):
    """The caller record for a room phone: a desk phone with no owner whose
    SIP login is `username` ("2002_p1", or the bare "2002"). Shaped like a
    person from lookup_user so the ordinary internal dialplan can route the
    call: the handset's label is the name, its uuid stands in for the person
    uuid (call records keep a stable owner; nothing joins it to `users`), and
    with no personal rules to read the call takes the company defaults.
    None when there is no such handset. Never raises."""
    if not domain or not username:
        return None
    extension = strip_suffix(username)
    db_name = domain_to_dbname(domain)
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT d.uuid, d.label, d.model, d.company_uuid, d.site_uuid
                FROM sip_devices d
                JOIN companies c ON c.uuid = d.company_uuid
                WHERE c.db_name = %s AND d.user_uuid IS NULL AND d.deleted_at IS NULL
                  AND (d.sip_username = %s OR d.sip_username = %s OR d.sip_username LIKE %s)
                ORDER BY d.created_at ASC
                LIMIT 1
            """, (db_name, username, extension, extension + "\\_p%"))
            row = cur.fetchone()
    except Exception as e:
        log("error", f"room phone caller lookup error: {e}", user=username, domain=domain)
        return None
    if not row:
        return None
    name = str(row.get("label") or row.get("model") or extension)
    return {"uuid": row["uuid"], "extension": extension, "first_name": name, "last_name": "",
            "caller_id": None, "company_uuid": row["company_uuid"], "site_uuid": row.get("site_uuid"),
            "name": name, "room_phone": True}


def lookup_user_by_extension(domain, extension):
    db_name = domain_to_dbname(domain)
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT u.uuid, u.extension, u.first_name, u.last_name,
                       u.caller_id, u.company_uuid, u.site_uuid,
                       CONCAT(u.first_name, ' ', u.last_name) AS name
                FROM users u
                JOIN companies c ON c.uuid = u.company_uuid
                WHERE c.db_name = %s AND u.extension = %s AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
                LIMIT 1
            """, (db_name, extension))
            row = cur.fetchone()
        return row
    except Exception as e:
        log("error", f"user by extension lookup error: {e}")
        return None


def lookup_did(did_number, company_uuid=None):
    try:
        conn = get_db()
        with conn.cursor() as cur:
            did_clean = re.sub(r'^\+', '', did_number)
            cur.execute("""
                SELECT d.*, c.db_name
                FROM did_numbers d
                JOIN companies c ON c.uuid = d.company_uuid
                WHERE (d.did_number = %s OR d.did_number = %s) AND d.status = 'A' AND d.deleted_at IS NULL
                LIMIT 1
            """, (did_number, f"+{did_clean}"))
            row = cur.fetchone()
        return row
    except Exception as e:
        log("error", f"DID lookup error: {e}")
        return None


def company_main_number(company_uuid):
    """The number the company marked as its main number, or None.

    Stored as company_settings section "numbers" -> main_did_number (see
    Company > Numbers > "Make main number"). Honoured only while it is still
    one of this company's ACTIVE numbers, so a released or re-assigned number
    can never be presented as the company's caller ID. Any failure is None:
    the caller then falls back to the oldest number exactly as before."""
    try:
        db_name = company_db_name(company_uuid)
        if not db_name:
            return None
        section = _as_object(company_section(db_name, "numbers"))
        number = str(section.get("main_did_number") or "").strip()
        if not number:
            return None
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT did_number FROM did_numbers
                WHERE company_uuid = %s AND status = 'A' AND deleted_at IS NULL AND did_number = %s
                LIMIT 1
            """, (company_uuid, number))
            row = cur.fetchone()
        return row["did_number"] if row else None
    except Exception as e:
        log("warn", f"main number lookup error: {e}", company=company_uuid)
        return None


def get_caller_did(company_uuid):
    main = company_main_number(company_uuid)
    if main:
        return main
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT did_number FROM did_numbers
                WHERE company_uuid = %s AND status = 'A' AND deleted_at IS NULL
                ORDER BY id LIMIT 1
            """, (company_uuid,))
            row = cur.fetchone()
        return row["did_number"] if row else None
    except Exception as e:
        log("error", f"caller DID lookup error: {e}")
        return None


# campaign caller ID: the console puts the campaign's number in X-CallerId on
# every campaign call. It is honoured only when it is one of this company's own
# active numbers; anything else leaves the caller ID as it was.
_owned_did_cache = {}
_owned_did_time = {}


def company_owns_did(company_uuid, number):
    key = (company_uuid, number)
    now = time.time()
    if key in _owned_did_cache and (now - _owned_did_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _owned_did_cache[key]
    owned = False
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT 1 FROM did_numbers
                WHERE company_uuid = %s AND did_number = %s AND status = 'A' AND deleted_at IS NULL
                LIMIT 1
            """, (company_uuid, number))
            owned = cur.fetchone() is not None
    except Exception as e:
        log("error", f"owned DID lookup error: {e}")
        return False
    _owned_did_cache[key] = owned
    _owned_did_time[key] = now
    return owned


def campaign_caller_id_override(params, company_uuid, caller_id):
    raw = params.get("variable_sip_h_X-CallerId") or ""
    try:
        raw = urllib.parse.unquote(str(raw))
    except Exception:
        raw = str(raw)
    wanted = re.sub(r"[^\d+]", "", raw.strip())
    if not wanted:
        return caller_id
    if not wanted.startswith("+"):
        wanted = "+" + wanted
    if wanted == caller_id:
        return caller_id
    if company_owns_did(company_uuid, wanted):
        log("info", "campaign caller-id applied", number=wanted, was=caller_id)
        return wanted
    log("warn", "campaign caller-id refused: not one of the company's numbers", number=wanted, kept=caller_id)
    return caller_id


# site_caller_id: a location's caller-ID rule reaches the outbound call
#
# Company > Locations offers three rules per location, saved on `sites` in
# the main database beside `users` and `did_numbers`:
#   MAIN    "Company main number" - show the company's main number, not the
#           person's own
#   CUSTOM  "Custom name"         - show `caller_id_name` as the name
#   BLANK   "Withheld"            - caller ID withheld
# Anything else (NULL, '', an unknown word) is "no rule": the call goes out
# exactly as it does today. Cached per location because this sits on the
# critical path of every outbound call.
# C12: the company's caller-ID name and a number's override of it. Imported
# here rather than inlined so the resolver can be unit-tested without the
# switch -- see backend-patches/fs-xml-api/c12-caller-id-name/tests.
import c12_caller_id_name

# C12: a room handset as a group member. The decision lives in its own
# module so it can be unit-tested without the switch -- see
# backend-patches/fs-xml-api/c12-room-operators/tests.
import c12_room_members

_site_caller_id_cache = {}
_site_caller_id_time = {}
SITE_CALLER_ID_TYPES = ("MAIN", "CUSTOM", "BLANK")
# What a withheld call shows as its name. The number is kept on purpose:
# carriers need a real number in From / P-Asserted-Identity, and it is the
# privacy header, not a missing number, that withholds it from the callee.
WITHHELD_CALLER_NAME = "Anonymous"


def _caller_id_text(value):
    """A name as it may safely appear in the dialplan XML this service hands
    the switch. build_internal_xml does not escape attribute values, so the
    four characters that would break the document are dropped rather than
    passed through."""
    text = str(value or "").strip()
    return re.sub(r'[<>&"]', "", text).strip()


# ---------------------------------------------------------------------------
# display_number: Company > Phone rules > "The number people see".
#
# The company rule and the person's own setting share one shape:
#   {"masking": {"type": {"value": "N|R|P|E|S"}, "value": "..."},
#    "incoming": {...}, "apply": bool, "locked": bool, "override": bool}
# Which one governs follows the rule's flags exactly as the API reads them
# (tenant-api companyRuleFlags.readRuleFlags): apply+locked = the company's
# for everyone; apply = the company's unless the person set their own; locked
# or nothing = the person's own. Legacy `override: true` means apply and open;
# legacy `override: false` means do not apply and locked, exactly as the API.
# ---------------------------------------------------------------------------
_display_number_cache = {}
_display_number_time = {}
DISPLAY_NUMBER_TYPES = ("R", "P", "E", "S")


def _rule_flags(node):
    node = _as_object(node)
    apply = node.get("apply")
    locked = node.get("locked")
    legacy = node.get("override")
    if legacy is True:
        fallback_apply, fallback_locked = True, False
    elif legacy is False:
        fallback_apply, fallback_locked = False, True
    else:
        fallback_apply, fallback_locked = False, False
    return (apply if isinstance(apply, bool) else fallback_apply,
            locked if isinstance(locked, bool) else fallback_locked)


def _masking_of(node):
    node = _as_object(node)
    masking = _as_object(node.get("masking"))
    mtype = _as_object(masking.get("type")).get("value") if isinstance(masking.get("type"), dict) else masking.get("type")
    mtype = str(mtype or "N").strip().upper()
    value = str(masking.get("value") or "").strip()
    if mtype not in DISPLAY_NUMBER_TYPES or not value:
        return None
    return {"type": mtype, "value": value}


def display_number_caller_id(db_name, company_uuid, user_uuid, site_uuid, caller_id):
    """The outgoing caller ID after company/office/person resolution.
    Returns caller_id unchanged where there is no rule, the rule is None, the
    chosen number is not the company's, or anything fails."""
    key = "%s:%s:%s" % (company_uuid, site_uuid, user_uuid)
    now = time.time()
    if key in _display_number_cache and (now - _display_number_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        chosen = _display_number_cache[key]
    else:
        chosen = None
        try:
            user = user_policy_record(company_uuid, user_uuid=user_uuid)
            person_node = _as_object(user.get("settings")).get("display_number") if user else None
            office_node = site_policy_section(company_uuid, site_uuid, "display_number")
            if office_node is None:
                # Preserve the exact old two-level decision until this office's
                # display-number section is saved centrally.
                company_node = company_section(db_name, "display_number") if db_name else None
                apply = _as_object(company_node).get("apply")
                locked = _as_object(company_node).get("locked")
                if isinstance(apply, bool) or isinstance(locked, bool):
                    old_apply, old_locked = bool(apply), bool(locked)
                else:
                    legacy = _as_object(company_node).get("override")
                    old_apply, old_locked = bool(legacy), bool(legacy)
                company_mask = _masking_of(company_node) if company_node else None
                person_mask = _masking_of(person_node) if person_node else None
                if old_apply and old_locked:
                    chosen = company_mask
                elif old_apply:
                    chosen = person_mask or company_mask
                else:
                    chosen = person_mask
            else:
                effective, source, locked_by = effective_policy_node(
                    db_name, company_uuid, site_uuid, "display_number", person_node)
                chosen = _masking_of(effective) if effective is not None else None
                if chosen:
                    log("info", "display-number policy resolved", company=company_uuid,
                        site=site_uuid, user=user_uuid, source=source, locked_by=locked_by)
        except Exception as e:
            log("error", "display-number rule lookup failed, leaving caller id as it is: %s" % e,
                company=company_uuid, user=user_uuid)
            return caller_id
        _display_number_cache[key] = chosen
        _display_number_time[key] = now
    if not chosen:
        return caller_id
    mtype, value = chosen["type"], chosen["value"]
    digits = re.sub(r"\D", "", value)
    base = str(caller_id or "")
    if mtype == "R":
        # did_numbers keeps numbers in E.164 with the plus; a rule typed without
        # it must still match, and the caller ID goes out the way the company
        # stores it (the same form the location and campaign rules use).
        candidates = ["+" + digits, digits] if digits else []
        owned = next((c for c in candidates if company_owns_did(company_uuid, c)), None)
        if not owned:
            log("warn", "display-number rule refused: not one of the company's numbers", number=value, kept=base)
            return caller_id
        result = owned
    elif mtype == "P":
        result = digits + base if digits else base
    elif mtype == "E":
        result = base + digits if digits else base
    elif mtype == "S":
        try:
            n = int(digits)
        except Exception:
            n = 0
        result = base[n:] if 0 < n < len(base) else base
    else:
        return caller_id
    if result != base:
        log("info", "display-number rule applied", rule=mtype, number=result, was=base)
    return result


def site_caller_id_rule(site_uuid, company_uuid):
    """The caller-ID rule of one location: {"type": ..., "name": ...} or None
    where there is no location, no rule, or the lookup fails.

    None must always mean "what happens today". The rule is a courtesy to the
    callee; a database hiccup silencing a company's outbound calls would be
    the far worse failure, so nothing here is allowed to raise.

    The company is part of the WHERE so a `users.site_uuid` pointing at some
    other company's location is ignored rather than trusted.
    """
    if not site_uuid or not company_uuid:
        return None
    key = "%s:%s" % (company_uuid, site_uuid)
    now = time.time()
    if key in _site_caller_id_cache and (now - _site_caller_id_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _site_caller_id_cache[key]
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT caller_id_type, caller_id_name FROM sites
                WHERE uuid = %s AND company_uuid = %s
                LIMIT 1
            """, (site_uuid, company_uuid))
            row = cur.fetchone()
    except Exception as e:
        # Not cached: the next call tries again, and until then goes out as
        # today.
        log("error", "site caller-id lookup failed, leaving caller id as it is: %s" % e,
            site=site_uuid, company=company_uuid)
        return None
    rule = None
    if row:
        rule_type = str(row.get("caller_id_type") or "").strip().upper()
        if rule_type in SITE_CALLER_ID_TYPES:
            rule = {"type": rule_type, "name": _caller_id_text(row.get("caller_id_name"))}
    # "No site" and "no rule" are cached too - they are the common case and
    # cost a query per call otherwise.
    _site_caller_id_cache[key] = rule
    _site_caller_id_time[key] = now
    return rule


def site_caller_id_actions(rule, caller_id, company_uuid):
    """What the rule adds to the outbound dialplan: (extra actions, the number
    the call goes out with). The caller splices the actions in right after
    the effective_caller_id_* sets, so everything after them - recording,
    the bridge - sees the final values. An empty list and the same number
    means the rule changed nothing."""
    if not rule:
        return [], caller_id
    rule_type = rule.get("type")

    if rule_type == "CUSTOM":
        name = _caller_id_text(rule.get("name"))
        if not name:
            return [], caller_id
        log("info", "site caller-id rule applied", rule="CUSTOM", name=name, number=caller_id)
        return [
            {"application": "set", "data": "mcm_site_caller_id=CUSTOM"},
            {"application": "set", "data": f"effective_caller_id_name={name}"},
        ], caller_id

    if rule_type == "MAIN":
        main_number = get_caller_did(company_uuid)
        if not main_number:
            return [], caller_id
        log("info", "site caller-id rule applied", rule="MAIN", number=main_number, was=caller_id)
        # The caller rebinds caller_id to main_number, so the existing
        # effective_caller_id_number set and the bridge's From both carry it.
        return [
            {"application": "set", "data": "mcm_site_caller_id=MAIN"},
        ], main_number

    if rule_type == "BLANK":
        log("info", "site caller-id rule applied", rule="BLANK", number=caller_id)
        # export, not set, so the privacy request reaches the carrier leg the
        # bridge creates - the same way the outbound X- headers travel.
        return [
            {"application": "set", "data": "mcm_site_caller_id=BLANK"},
            {"application": "export", "data": "origination_privacy=hide_name:hide_number"},
            {"application": "export", "data": "sip_h_Privacy=id"},
            {"application": "set", "data": f"effective_caller_id_name={WITHHELD_CALLER_NAME}"},
        ], caller_id

    return [], caller_id


_cached_provider = None
_provider_cache_time = 0

def get_outbound_provider():
    global _cached_provider, _provider_cache_time
    import time
    now = time.time()
    if _cached_provider and (now - _provider_cache_time) < 300:
        return _cached_provider
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT uuid, name, host_ip_outbound, add_prefix, remove_prefix
                FROM providers
                WHERE status = 'A' AND type = 'CALL' AND host_ip_outbound IS NOT NULL
                ORDER BY providerID LIMIT 1
            """)
            row = cur.fetchone()
        if row:
            log("info", "outbound provider", name=row["name"], ip=row["host_ip_outbound"],
                add=row.get("add_prefix", ""), remove=row.get("remove_prefix", ""))
            _cached_provider = row
            _provider_cache_time = now
        return row
    except Exception as e:
        log("error", f"provider lookup error: {e}")
        return _cached_provider


# ---------------------------------------------------------------------------
# Outbound carrier failover.
#
# providers.failover_provider has existed on the model since the table was
# created but nothing ever read it, so every outbound call has had exactly one
# carrier leg and a 5xx from that carrier ended the call. FreeSWITCH dials
# "|"-separated legs in order, so a second leg is only ever tried when the
# first fails - which is the whole mechanism, no Kamailio change needed.
#
# Two guards, both deliberate:
#   - no failover_provider set  -> single leg, byte-identical to before
#   - failover resolves to the SAME host_ip_outbound -> ignored, because the
#     current data has two provider rows sharing one gateway and retrying it
#     would dress up a repeat failure as resilience.
# ---------------------------------------------------------------------------

_cached_failover = {}
_failover_cache_time = {}


def get_failover_provider(primary):
    """The provider named by primary.failover_provider, or None."""
    global _cached_failover, _failover_cache_time
    import time as _time
    fo_uuid = (primary or {}).get("failover_provider") or ""
    if not fo_uuid:
        return None
    now = _time.time()
    if fo_uuid in _cached_failover and (now - _failover_cache_time.get(fo_uuid, 0)) < 300:
        row = _cached_failover[fo_uuid]
    else:
        try:
            conn = get_db()
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT uuid, name, host_ip_outbound, add_prefix, remove_prefix
                    FROM providers
                    WHERE uuid = %s AND status = 'A' AND type = 'CALL'
                      AND host_ip_outbound IS NOT NULL
                    LIMIT 1
                """, (fo_uuid,))
                row = cur.fetchone()
            _cached_failover[fo_uuid] = row
            _failover_cache_time[fo_uuid] = now
        except Exception as e:
            log("error", f"failover provider lookup error: {e}")
            return None
    if not row:
        log("warn", "failover_provider set but not usable", uuid=fo_uuid)
        return None
    if (row.get("host_ip_outbound") or "") == ((primary or {}).get("host_ip_outbound") or ""):
        log("info", "failover ignored, same gateway as primary",
            failover=row.get("name"), ip=row.get("host_ip_outbound"))
        return None
    return row


def carrier_leg(provider_ip, formatted_dest, caller_id):
    """One carrier dial string.

    Every leg carries identical channel variables so a failover attempt
    negotiates exactly like the primary did - same codecs, and rtcp_mux off so
    no WebRTC-only attribute reaches a plain SIP trunk.
    """
    return (# [ws-keepalive lane 16 Sep 2026] G729 removed: mod_g729 is passthrough-only, so a
    # G.729 carrier leg cannot be transcoded to a WebRTC (Opus) browser leg;
    # 125 outbound calls died 300 ms into early media on 16 Sep.
    "{sip_h_X-Outbound=Y,leg_timeout=90,absolute_codec_string='PCMA,PCMU',"
            "rtcp_mux=false,sip_route_uri=sip:127.0.0.1:5060,"
            "sip_from_uri=sip:" + str(caller_id) + "@" + str(SERVER_IP) + "}"
            "sofia/external-carrier/" + str(formatted_dest) + "@" + str(provider_ip))


# ---------------------------------------------------------------------------
# On-net routing: a call to a number hosted here never leaves the platform.
#
# It used to. The leg went to the outbound carrier, came back in through the
# inbound carrier a few hundred milliseconds later, was paid for twice, and
# failed outright whenever the outbound carrier held no route back to that
# number ("503 Service Unavailable / X-Reason: Routes Exhausted").
#
# loopback/<number>/public lands in the same dialplan the returning carrier leg
# landed in, so the destination number's own routing - hours, channel limit,
# greetings, EXTENSION/QUEUE/IVR/DEPARTMENT, voicemail, recording - is reused
# unchanged rather than reimplemented.
#
# Billing is deliberately untouched: the A-leg is still rated exactly as before.
# Kill switch: MCM_ONNET_ROUTING=0 in .env, then restart.
# ---------------------------------------------------------------------------
ONNET_ROUTING = str(os.environ.get("MCM_ONNET_ROUTING", "1")).lower() not in ("0", "false", "no")
ONNET_HOP_VARIABLE = "mcm_onnet_hop"
_onnet_cache = {}
_onnet_time = {}


def _onnet_safe(value):
    """A value safe to put inside a [^^:a=1:b=2] list.

    The list is colon-separated and bracket-delimited, so a caller name like
    "Sales: inbound" or "Smith [EU]" would otherwise split the list and corrupt
    every variable after it.
    """
    return re.sub(r"[\[\]:,]", " ", str(value or "")).strip()


def onnet_destination(dest):
    """The DID row for `dest` when that number is hosted on this platform.

    Asked on every outbound call, so the answer is cached for
    CALLING_RULES_CACHE_SECONDS - it only changes when a number is bought,
    released or suspended. A failure caches None, which sends the call to the
    carrier: the safe direction.
    """
    digits = re.sub(r"\D", "", str(dest or ""))
    if not digits:
        return None
    now = time.time()
    if digits in _onnet_cache and (now - _onnet_time.get(digits, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _onnet_cache[digits]
    row = None
    try:
        row = lookup_did(digits)
    except Exception as e:
        log("warn", "on-net lookup failed, dialling out instead: %s" % e, dst=dest)
    _onnet_cache[digits] = row
    _onnet_time[digits] = now
    return row


def onnet_leg(dest, caller_id, caller_name, params):
    """A loopback leg when `dest` is a number on this platform, else None.

    None always means "dial the carrier exactly as before", so every unexpected
    condition falls back to today's behaviour.
    """
    if not ONNET_ROUTING:
        return None
    if str(params.get("variable_" + ONNET_HOP_VARIABLE) or "").strip():
        # This call IS the inside of an on-net leg. Whatever it dials goes to
        # the carrier, so numbers that point at each other cannot spin here.
        log("info", "already inside an on-net call, dialling out", dst=dest)
        return None
    digits = re.sub(r"\D", "", str(dest or ""))
    row = onnet_destination(digits)
    if not row:
        return None
    # The B-leg must be routed in the DESTINATION's tenant, not the caller's.
    # Taken from the DID row's own db_name so it cannot be inherited wrongly.
    db_name = str(row.get("db_name") or "")
    if not db_name.startswith(DATABASE_PREFIX):
        log("warn", "on-net destination has no resolvable tenant, dialling out",
            dst=dest, db_name=db_name)
        return None
    dest_domain = "%s.%s" % (db_name[len(DATABASE_PREFIX):], BASE_DOMAIN)
    legvars = ":".join([
        "%s=1" % ONNET_HOP_VARIABLE,
        "sip_h_X-Domain=%s" % dest_domain,
        "origination_caller_id_number=%s" % _onnet_safe(caller_id),
        "origination_caller_id_name=%s" % _onnet_safe(caller_name),
    ])
    log("info", "on-net call, staying inside the platform", dst=dest,
        dst_company=row.get("company_uuid"), caller_id=caller_id)
    return "[^^:%s]loopback/%s/public" % (legvars, digits)


def outbound_dialstring(provider, dest, caller_id):
    """Primary carrier leg, plus a failover leg when one is genuinely different.

    Each provider formats the number with its own add/remove prefix, so the
    failover leg is built from the raw destination rather than reusing the
    primary's formatting.
    """
    legs = [carrier_leg(provider["host_ip_outbound"],
                        format_outbound_number(dest, provider), caller_id)]
    backup = get_failover_provider(provider)
    if backup:
        legs.append(carrier_leg(backup["host_ip_outbound"],
                                format_outbound_number(dest, backup), caller_id))
        log("info", "outbound failover armed",
            primary=provider.get("name"), backup=backup.get("name"),
            backup_ip=backup.get("host_ip_outbound"))
    return "|".join(legs)


def format_outbound_number(dest, provider):
    number = re.sub(r'^\+', '', dest)
    remove_prefix = provider.get("remove_prefix") or ""
    if remove_prefix and number.startswith(remove_prefix):
        number = number[len(remove_prefix):]
    add_prefix = provider.get("add_prefix") or ""
    return f"{add_prefix}{number}"


from xml.sax.saxutils import escape as _xml_escape

_XML_ATTR_ENTITIES = {'"': "&quot;", "\n": "&#10;", "\r": "&#13;", "\t": "&#9;"}


def _xml_attr(value):
    """An XML attribute value, quotes included. Caller IDs, dialled numbers,
    SIP X-headers and tenant-entered names all end up here, so & < > " and
    line breaks become entities; the switch decodes them back to the exact
    text. A value without any of them renders byte-for-byte as before."""
    return '"' + _xml_escape(str(value), _XML_ATTR_ENTITIES) + '"'


def build_internal_xml(context, extension_name, actions):
    action_xml = ""
    for act in actions:
        app = act.get("application", "")
        data = act.get("data", "")
        action_xml += f'      <action application={_xml_attr(app)} data={_xml_attr(data)} />\n'
    return f"""<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<document type="freeswitch/xml">
  <section name="dialplan">
    <context name={_xml_attr(context)}>
      <extension name={_xml_attr(extension_name)}>
        <condition field="destination_number" expression="^(.*)$">
{action_xml}        </condition>
      </extension>
    </context>
  </section>
</document>"""



# --------------------------------------------------------------------------
# International calling control.
#
# Until now every number a person dialled was bridged to the carrier. If a
# password is stolen, the calls that follow are billed as real international
# minutes, and nothing here would have stopped them.
#
# The company's allowed countries are the ceiling; a person can be refused a
# country the company permits. Above both sits the rule that makes this safe
# to switch on: nothing configured means allow. No company has a list today,
# and reading "no list" as "allow nothing" would silence every outbound call.
# --------------------------------------------------------------------------

# Country data generated from the same phone-number library the web app uses,
# so the switch and the screens always agree about where a number is.
# CALLING_CODES maps a dialling code to every country that shares it; twelve
# codes are shared, so a number identifies a set, not always one country.
CALLING_CODES = {
    "211": ['SS'],
    "212": ['EH', 'MA'],
    "213": ['DZ'],
    "216": ['TN'],
    "218": ['LY'],
    "220": ['GM'],
    "221": ['SN'],
    "222": ['MR'],
    "223": ['ML'],
    "224": ['GN'],
    "225": ['CI'],
    "226": ['BF'],
    "227": ['NE'],
    "228": ['TG'],
    "229": ['BJ'],
    "230": ['MU'],
    "231": ['LR'],
    "232": ['SL'],
    "233": ['GH'],
    "234": ['NG'],
    "235": ['TD'],
    "236": ['CF'],
    "237": ['CM'],
    "238": ['CV'],
    "239": ['ST'],
    "240": ['GQ'],
    "241": ['GA'],
    "242": ['CG'],
    "243": ['CD'],
    "244": ['AO'],
    "245": ['GW'],
    "246": ['IO'],
    "247": ['AC'],
    "248": ['SC'],
    "249": ['SD'],
    "250": ['RW'],
    "251": ['ET'],
    "252": ['SO'],
    "253": ['DJ'],
    "254": ['KE'],
    "255": ['TZ'],
    "256": ['UG'],
    "257": ['BI'],
    "258": ['MZ'],
    "260": ['ZM'],
    "261": ['MG'],
    "262": ['RE', 'YT'],
    "263": ['ZW'],
    "264": ['NA'],
    "265": ['MW'],
    "266": ['LS'],
    "267": ['BW'],
    "268": ['SZ'],
    "269": ['KM'],
    "290": ['SH', 'TA'],
    "291": ['ER'],
    "297": ['AW'],
    "298": ['FO'],
    "299": ['GL'],
    "350": ['GI'],
    "351": ['PT'],
    "352": ['LU'],
    "353": ['IE'],
    "354": ['IS'],
    "355": ['AL'],
    "356": ['MT'],
    "357": ['CY'],
    "358": ['AX', 'FI'],
    "359": ['BG'],
    "370": ['LT'],
    "371": ['LV'],
    "372": ['EE'],
    "373": ['MD'],
    "374": ['AM'],
    "375": ['BY'],
    "376": ['AD'],
    "377": ['MC'],
    "378": ['SM'],
    "380": ['UA'],
    "381": ['RS'],
    "382": ['ME'],
    "383": ['XK'],
    "385": ['HR'],
    "386": ['SI'],
    "387": ['BA'],
    "389": ['MK'],
    "420": ['CZ'],
    "421": ['SK'],
    "423": ['LI'],
    "500": ['FK'],
    "501": ['BZ'],
    "502": ['GT'],
    "503": ['SV'],
    "504": ['HN'],
    "505": ['NI'],
    "506": ['CR'],
    "507": ['PA'],
    "508": ['PM'],
    "509": ['HT'],
    "590": ['BL', 'GP', 'MF'],
    "591": ['BO'],
    "592": ['GY'],
    "593": ['EC'],
    "594": ['GF'],
    "595": ['PY'],
    "596": ['MQ'],
    "597": ['SR'],
    "598": ['UY'],
    "599": ['BQ', 'CW'],
    "670": ['TL'],
    "672": ['NF'],
    "673": ['BN'],
    "674": ['NR'],
    "675": ['PG'],
    "676": ['TO'],
    "677": ['SB'],
    "678": ['VU'],
    "679": ['FJ'],
    "680": ['PW'],
    "681": ['WF'],
    "682": ['CK'],
    "683": ['NU'],
    "685": ['WS'],
    "686": ['KI'],
    "687": ['NC'],
    "688": ['TV'],
    "689": ['PF'],
    "690": ['TK'],
    "691": ['FM'],
    "692": ['MH'],
    "850": ['KP'],
    "852": ['HK'],
    "853": ['MO'],
    "855": ['KH'],
    "856": ['LA'],
    "880": ['BD'],
    "886": ['TW'],
    "960": ['MV'],
    "961": ['LB'],
    "962": ['JO'],
    "963": ['SY'],
    "964": ['IQ'],
    "965": ['KW'],
    "966": ['SA'],
    "967": ['YE'],
    "968": ['OM'],
    "970": ['PS'],
    "971": ['AE'],
    "972": ['IL'],
    "973": ['BH'],
    "974": ['QA'],
    "975": ['BT'],
    "976": ['MN'],
    "977": ['NP'],
    "992": ['TJ'],
    "993": ['TM'],
    "994": ['AZ'],
    "995": ['GE'],
    "996": ['KG'],
    "998": ['UZ'],
    "20": ['EG'],
    "27": ['ZA'],
    "30": ['GR'],
    "31": ['NL'],
    "32": ['BE'],
    "33": ['FR'],
    "34": ['ES'],
    "36": ['HU'],
    "39": ['IT', 'VA'],
    "40": ['RO'],
    "41": ['CH'],
    "43": ['AT'],
    "44": ['GB', 'GG', 'IM', 'JE'],
    "45": ['DK'],
    "46": ['SE'],
    "47": ['NO', 'SJ'],
    "48": ['PL'],
    "49": ['DE'],
    "51": ['PE'],
    "52": ['MX'],
    "53": ['CU'],
    "54": ['AR'],
    "55": ['BR'],
    "56": ['CL'],
    "57": ['CO'],
    "58": ['VE'],
    "60": ['MY'],
    "61": ['AU', 'CC', 'CX'],
    "62": ['ID'],
    "63": ['PH'],
    "64": ['NZ'],
    "65": ['SG'],
    "66": ['TH'],
    "81": ['JP'],
    "82": ['KR'],
    "84": ['VN'],
    "86": ['CN'],
    "90": ['TR'],
    "91": ['IN'],
    "92": ['PK'],
    "93": ['AF'],
    "94": ['LK'],
    "95": ['MM'],
    "98": ['IR'],
    "1": ['AG', 'AI', 'AS', 'BB', 'BM', 'BS', 'CA', 'DM', 'DO', 'GD', 'GU', 'JM', 'KN', 'KY', 'LC', 'MP', 'MS', 'PR', 'SX', 'TC', 'TT', 'US', 'VC', 'VG', 'VI'],
    "7": ['KZ', 'RU'],
}

# +1 covers the United States, Canada and much of the Caribbean on one code,
# and it is where stolen-password fraud concentrates, so it is resolved exactly
# by area code rather than guessed.
NANP_AREA = {
    "201": "US",
    "202": "US",
    "203": "US",
    "204": "CA",
    "205": "US",
    "206": "US",
    "207": "US",
    "208": "US",
    "209": "US",
    "210": "US",
    "212": "US",
    "213": "US",
    "214": "US",
    "215": "US",
    "216": "US",
    "217": "US",
    "218": "US",
    "219": "US",
    "220": "US",
    "223": "US",
    "224": "US",
    "225": "US",
    "226": "CA",
    "227": "US",
    "228": "US",
    "229": "US",
    "231": "US",
    "234": "US",
    "235": "US",
    "236": "CA",
    "239": "US",
    "240": "US",
    "242": "BS",
    "246": "BB",
    "248": "US",
    "249": "CA",
    "250": "CA",
    "251": "US",
    "252": "US",
    "253": "US",
    "254": "US",
    "256": "US",
    "257": "CA",
    "260": "US",
    "262": "US",
    "263": "CA",
    "264": "AI",
    "267": "US",
    "268": "AG",
    "269": "US",
    "270": "US",
    "272": "US",
    "274": "US",
    "276": "US",
    "279": "US",
    "281": "US",
    "283": "US",
    "284": "VG",
    "289": "CA",
    "301": "US",
    "302": "US",
    "303": "US",
    "304": "US",
    "305": "US",
    "306": "CA",
    "307": "US",
    "308": "US",
    "309": "US",
    "310": "US",
    "312": "US",
    "313": "US",
    "314": "US",
    "315": "US",
    "316": "US",
    "317": "US",
    "318": "US",
    "319": "US",
    "320": "US",
    "321": "US",
    "323": "US",
    "324": "US",
    "325": "US",
    "326": "US",
    "327": "US",
    "329": "US",
    "330": "US",
    "331": "US",
    "332": "US",
    "334": "US",
    "336": "US",
    "337": "US",
    "339": "US",
    "340": "VI",
    "341": "US",
    "343": "CA",
    "345": "KY",
    "346": "US",
    "347": "US",
    "350": "US",
    "351": "US",
    "352": "US",
    "353": "US",
    "354": "CA",
    "360": "US",
    "361": "US",
    "363": "US",
    "364": "US",
    "365": "CA",
    "367": "CA",
    "368": "CA",
    "369": "US",
    "380": "US",
    "382": "CA",
    "385": "US",
    "386": "US",
    "401": "US",
    "402": "US",
    "403": "CA",
    "404": "US",
    "405": "US",
    "406": "US",
    "407": "US",
    "408": "US",
    "409": "US",
    "410": "US",
    "412": "US",
    "413": "US",
    "414": "US",
    "415": "US",
    "416": "CA",
    "417": "US",
    "418": "CA",
    "419": "US",
    "423": "US",
    "424": "US",
    "425": "US",
    "428": "CA",
    "430": "US",
    "431": "CA",
    "432": "US",
    "434": "US",
    "435": "US",
    "437": "CA",
    "438": "CA",
    "440": "US",
    "441": "BM",
    "442": "US",
    "443": "US",
    "445": "US",
    "447": "US",
    "448": "US",
    "450": "CA",
    "458": "US",
    "463": "US",
    "464": "US",
    "468": "CA",
    "469": "US",
    "470": "US",
    "473": "GD",
    "474": "CA",
    "475": "US",
    "478": "US",
    "479": "US",
    "480": "US",
    "484": "US",
    "500": "US",
    "501": "US",
    "502": "US",
    "503": "US",
    "504": "US",
    "505": "US",
    "506": "CA",
    "507": "US",
    "508": "US",
    "509": "US",
    "510": "US",
    "512": "US",
    "513": "US",
    "514": "CA",
    "515": "US",
    "516": "US",
    "517": "US",
    "518": "US",
    "519": "CA",
    "520": "US",
    "521": "US",
    "522": "US",
    "525": "US",
    "526": "US",
    "527": "US",
    "528": "US",
    "529": "US",
    "530": "US",
    "531": "US",
    "532": "US",
    "533": "US",
    "534": "US",
    "539": "US",
    "540": "US",
    "541": "US",
    "544": "US",
    "548": "CA",
    "551": "US",
    "557": "US",
    "559": "US",
    "561": "US",
    "562": "US",
    "563": "US",
    "564": "US",
    "566": "US",
    "567": "US",
    "570": "US",
    "571": "US",
    "572": "US",
    "573": "US",
    "574": "US",
    "575": "US",
    "577": "US",
    "579": "CA",
    "580": "US",
    "581": "CA",
    "582": "US",
    "584": "CA",
    "585": "US",
    "586": "US",
    "587": "CA",
    "588": "US",
    "600": "CA",
    "601": "US",
    "602": "US",
    "603": "US",
    "604": "CA",
    "605": "US",
    "606": "US",
    "607": "US",
    "608": "US",
    "609": "US",
    "610": "US",
    "612": "US",
    "613": "CA",
    "614": "US",
    "615": "US",
    "616": "US",
    "617": "US",
    "618": "US",
    "619": "US",
    "620": "US",
    "622": "CA",
    "623": "US",
    "626": "US",
    "628": "US",
    "629": "US",
    "630": "US",
    "631": "US",
    "633": "CA",
    "636": "US",
    "639": "CA",
    "640": "US",
    "641": "US",
    "645": "US",
    "646": "US",
    "647": "CA",
    "649": "TC",
    "650": "US",
    "651": "US",
    "656": "US",
    "657": "US",
    "658": "JM",
    "659": "US",
    "660": "US",
    "661": "US",
    "662": "US",
    "664": "MS",
    "667": "US",
    "669": "US",
    "670": "MP",
    "671": "GU",
    "672": "CA",
    "678": "US",
    "680": "US",
    "681": "US",
    "682": "US",
    "683": "CA",
    "684": "AS",
    "686": "US",
    "689": "US",
    "701": "US",
    "702": "US",
    "703": "US",
    "704": "US",
    "705": "CA",
    "706": "US",
    "707": "US",
    "708": "US",
    "709": "CA",
    "712": "US",
    "713": "US",
    "714": "US",
    "715": "US",
    "716": "US",
    "717": "US",
    "718": "US",
    "719": "US",
    "720": "US",
    "721": "SX",
    "724": "US",
    "725": "US",
    "726": "US",
    "727": "US",
    "728": "US",
    "730": "US",
    "731": "US",
    "732": "US",
    "734": "US",
    "737": "US",
    "738": "US",
    "740": "US",
    "742": "CA",
    "743": "US",
    "747": "US",
    "748": "US",
    "753": "CA",
    "754": "US",
    "757": "US",
    "758": "LC",
    "760": "US",
    "762": "US",
    "763": "US",
    "765": "US",
    "767": "DM",
    "769": "US",
    "770": "US",
    "771": "US",
    "772": "US",
    "773": "US",
    "774": "US",
    "775": "US",
    "778": "CA",
    "779": "US",
    "780": "CA",
    "781": "US",
    "782": "CA",
    "784": "VC",
    "785": "US",
    "786": "US",
    "787": "PR",
    "800": "US",
    "801": "US",
    "802": "US",
    "803": "US",
    "804": "US",
    "805": "US",
    "806": "US",
    "807": "CA",
    "808": "US",
    "809": "DO",
    "810": "US",
    "812": "US",
    "813": "US",
    "814": "US",
    "815": "US",
    "816": "US",
    "817": "US",
    "818": "US",
    "819": "CA",
    "820": "US",
    "821": "US",
    "825": "CA",
    "826": "US",
    "828": "US",
    "829": "DO",
    "830": "US",
    "831": "US",
    "832": "US",
    "833": "US",
    "835": "US",
    "838": "US",
    "839": "US",
    "840": "US",
    "843": "US",
    "844": "US",
    "845": "US",
    "847": "US",
    "848": "US",
    "849": "DO",
    "850": "US",
    "854": "US",
    "855": "US",
    "856": "US",
    "857": "US",
    "858": "US",
    "859": "US",
    "860": "US",
    "862": "US",
    "863": "US",
    "864": "US",
    "865": "US",
    "866": "US",
    "867": "CA",
    "868": "TT",
    "869": "KN",
    "870": "US",
    "872": "US",
    "873": "CA",
    "876": "JM",
    "877": "US",
    "878": "US",
    "879": "CA",
    "888": "US",
    "900": "US",
    "901": "US",
    "902": "CA",
    "903": "US",
    "904": "US",
    "905": "CA",
    "906": "US",
    "907": "US",
    "908": "US",
    "909": "US",
    "910": "US",
    "912": "US",
    "913": "US",
    "914": "US",
    "915": "US",
    "916": "US",
    "917": "US",
    "918": "US",
    "919": "US",
    "920": "US",
    "925": "US",
    "928": "US",
    "929": "US",
    "930": "US",
    "931": "US",
    "934": "US",
    "936": "US",
    "937": "US",
    "938": "US",
    "939": "PR",
    "940": "US",
    "941": "US",
    "942": "CA",
    "943": "US",
    "945": "US",
    "947": "US",
    "948": "US",
    "949": "US",
    "951": "US",
    "952": "US",
    "954": "US",
    "956": "US",
    "959": "US",
    "970": "US",
    "971": "US",
    "972": "US",
    "973": "US",
    "975": "US",
    "978": "US",
    "979": "US",
    "980": "US",
    "983": "US",
    "984": "US",
    "985": "US",
    "986": "US",
    "989": "US",
}


# Anything this short is an extension, a service code or a short code - never an
# international call. Settled before the dialling codes, because a four-digit
# extension beginning with 1 otherwise reads as a North American number and the
# whole +1 zone comes back as its possible home.
INTERNAL_MAX_DIGITS = 4
SHORTEST_REAL_NUMBER = 7


def countries_of_number(dest):
    """Every country a dialled number could belong to.

    A set rather than one country, because twelve dialling codes are shared -
    +44 covers the United Kingdom, Guernsey, Jersey and the Isle of Man. Where
    the code is +1 the area code settles it exactly, since that zone spans the
    United States, Canada and the Caribbean and is where stolen-password fraud
    concentrates.

    An empty set means "cannot be placed", which is read everywhere here as
    "do not block".
    """
    number = re.sub(r"\D", "", str(dest or ""))
    if len(number) < SHORTEST_REAL_NUMBER:
        return set()

    best_code = ""
    for code in CALLING_CODES:
        if number.startswith(code) and len(code) > len(best_code):
            best_code = code
    if not best_code:
        return set()

    if best_code == "1":
        iso = NANP_AREA.get(number[1:4])
        return {iso} if iso else set(CALLING_CODES["1"])

    return set(CALLING_CODES[best_code])


def is_international(dest, from_number):
    """Is this call leaving the caller's own country?

    Used only to decide whether the outbound concurrency ceiling applies, so
    an unreadable caller ID counts as international rather than domestic: the
    ceiling is generous, and the failure we are guarding against is a stolen
    password dialling abroad from an account whose own number we cannot place.
    """
    candidates = countries_of_number(dest)
    if not candidates:
        return False  # a number we cannot place is not evidence of anything
    home = countries_of_number(from_number)
    if home and (candidates & home):
        return False
    return True


def international_refusal(dest, from_number, rules):
    """A reason to refuse this call, or None to let it through.

    The order matters and is structural rather than remembered: the company's
    rule is the ceiling and is checked first, then the person's own permission
    narrows it further. A person can never be granted a country the company has
    ruled out.

    "Abroad" is judged against the caller's own number rather than a country
    field on the company record. That field is free text - a name in some rows,
    a code in others - and a rule that had to guess which would fail quietly and
    in the dangerous direction. The number somebody calls from is unambiguous.
    """
    restricted = rules.get("restricted") is True
    person_allowed = rules.get("person_allowed")

    # Nothing decided anywhere: behave exactly as the platform does today.
    if not restricted and person_allowed is None:
        return None

    number = re.sub(r"\D", "", str(dest or ""))
    if len(number) <= INTERNAL_MAX_DIGITS:
        return None  # an extension is never an international call

    candidates = countries_of_number(dest)
    if not candidates:
        # A number we cannot place is not evidence of abuse, and blocking it
        # would break valid dialling we simply do not recognise.
        return None

    home = countries_of_number(from_number)
    if home and (candidates & home):
        return None  # calling your own country is not calling abroad

    # --- the company's ceiling ---
    if restricted:
        allowed = rules.get("company_countries") or set()
        if not allowed:
            return "this company is not set up to call other countries"
        if not (candidates & allowed):
            return "this country is not on the company's allowed list"

    # --- then the person ---
    if person_allowed is False:
        return "this person is not allowed to call other countries"

    if person_allowed is True:
        narrowed = rules.get("person_countries") or set()
        if narrowed and not (candidates & narrowed):
            return "this country is not on this person's allowed list"

    return None


_calling_rules_cache = {}
_calling_rules_time = {}
CALLING_RULES_CACHE_SECONDS = 60

# Presence - Available / Busy / Do not disturb - is the one thing on a person's
# record that they change several times an hour and expect to take effect on the
# next call. It rides on person_record(), so that read gets its own short window
# instead of the shared 60 s one. See patch_presence_cache_ttl.py for why this
# is a separate number and not a lower shared one.
PRESENCE_CACHE_SECONDS = 5

# The company's rule lives on a reserved settings record rather than a column,
# which is where the rest of the company-wide settings already live.
COMPANY_DEFAULT_TEMPLATE = "Company Default"
# Recording is OFF unless a company explicitly turns it on. Recording somebody
# who never asked to be recorded is the expensive mistake here, not missing a
# recording somebody wanted - so an absent or unreadable setting means off.
DEFAULT_RECORDING_MODE = "off"

# ALWAYS give lua an absolute path. A bare script name is resolved against
# /usr/share/freeswitch/scripts, which is empty on this box, and the failure is
# silent - "cannot open" in the log and the call carries on. Every script lives
# under FS_SCRIPTS. This has already been reintroduced once by a later edit, so
# if you are adding a lua action: use this constant, not a bare name.
FS_SCRIPTS = "/etc/freeswitch/scripts/"


def _country_set(raw):
    """A stored country list, whatever shape it arrives in.

    Messaging keeps these as objects carrying `country_code_iso2`; the newer
    screens write plain codes. Both are read, because failing to understand one
    of them would block calls that should go through.
    """
    if not isinstance(raw, list):
        return set()
    found = set()
    for entry in raw:
        if isinstance(entry, dict):
            iso = entry.get("country_code_iso2") or entry.get("iso2") or entry.get("code")
        else:
            iso = entry
        iso = str(iso or "").strip().upper()
        if iso:
            found.add(iso)
    return found


def _as_object(value):
    if isinstance(value, str):
        try:
            return json.loads(value)
        except Exception:
            return {}
    return value or {}


# company_settings: sections are read through company_section()
#
# A tenant that has not been given the table yet is remembered here, so the
# lookup that is known to fail is skipped for CALLING_RULES_CACHE_SECONDS
# rather than tried on every call. db_name -> the time the table was missing.
_company_settings_missing = {}

# MySQL's code for "table doesn't exist". pymysql raises it as args[0].
MYSQL_NO_SUCH_TABLE = 1146


def _mysql_error_code(exc):
    args = getattr(exc, "args", None) or ()
    return args[0] if args and isinstance(args[0], int) else None


def company_section(db_name, section):
    """One company-wide setting, e.g. 'recording', 'operational_hours'.

    Read from `<db>.company_settings`, the table the API writes company
    settings to now, one row per section. Where that table has not arrived
    yet, or has no row for this section, the value comes from the same place
    it always did: the top-level key of that name on the "Company Default"
    template row. So a tenant migrated yesterday, one migrated next week and
    one never migrated all read correctly through the one function.

    Returns the parsed JSON for the section, or None where nobody has set it.
    Only the fallback read is allowed to raise: a failure there reaches the
    caller's own `except`, which is where today's defaults live. A failure on
    the new table never does - it just means "read the old place".
    """
    if not db_name:
        return None
    conn = get_db()
    now = time.time()
    missing_at = _company_settings_missing.get(db_name)
    if missing_at is None or (now - missing_at) >= CALLING_RULES_CACHE_SECONDS:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT settings FROM `%s`.company_settings WHERE section = %%s LIMIT 1" % db_name,
                    (section,),
                )
                row = cur.fetchone()
            _company_settings_missing.pop(db_name, None)
            # A row with a NULL value is "not set here", not "set to nothing".
            if row and row.get("settings") is not None:
                return _as_object(row.get("settings"))
        except Exception as e:
            if _mysql_error_code(e) == MYSQL_NO_SUCH_TABLE:
                if missing_at is None:
                    log("info", "no company_settings table yet, reading the template row", db=db_name)
                _company_settings_missing[db_name] = now
            else:
                log("error", "company_settings lookup failed, reading the template row: %s" % e,
                    db=db_name, section=section)

    with conn.cursor() as cur:
        cur.execute(
            "SELECT settings FROM `%s`.user_template WHERE name = %%s LIMIT 1" % db_name,
            (COMPANY_DEFAULT_TEMPLATE,),
        )
        row = cur.fetchone() or {}
    return _as_object(row.get("settings")).get(section)


# Central company -> office -> user policy resolver. Office sections live in
# the main database beside users/sites, never in a PBX-owned copy. Short caches
# protect the live call path while keeping an admin save visible within the same
# window as every other dialplan setting.
OFFICE_POLICY_SECTIONS = (
    "voicemail_pin", "recording", "transcription", "ai_call_monitoring",
    "display_number", "operational_hours",
)
_site_policy_cache = {}
_site_policy_time = {}
_user_policy_cache = {}
_user_policy_time = {}
_voicemail_pin_rollout_cache = {}
_voicemail_pin_rollout_time = {}


def site_policy_section(company_uuid, site_uuid, section):
    """One authoritative office section, or None. Tenant ownership is checked
    in both the policy row and sites row so a bad site UUID cannot cross tenants."""
    if section not in OFFICE_POLICY_SECTIONS or not company_uuid or not site_uuid:
        return None
    key = (str(company_uuid), str(site_uuid), str(section))
    now = time.time()
    if key in _site_policy_cache and (now - _site_policy_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _site_policy_cache[key]
    value = None
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT p.settings
                FROM site_policy_sections p
                JOIN sites s ON s.uuid = p.site_uuid
                            AND s.company_uuid = p.company_uuid
                            AND s.deleted_at IS NULL
                WHERE p.company_uuid = %s AND p.site_uuid = %s AND p.section = %s
                LIMIT 1
            """, (company_uuid, site_uuid, section))
            row = cur.fetchone() or {}
        if row.get("settings") is not None:
            parsed = _as_object(row.get("settings"))
            value = parsed if isinstance(parsed, (dict, list)) else None
    except Exception as e:
        log("error", "central office policy lookup failed, using higher/lower scope: %s" % e,
            company=company_uuid, site=site_uuid, section=section)
        return None
    _site_policy_cache[key] = value
    _site_policy_time[key] = now
    return value


def user_policy_record(company_uuid, user_uuid=None, extension=None):
    """The user's site and settings from the central users row. None on any
    mismatch/failure; a policy lookup must never stop a call."""
    identity = str(user_uuid or extension or "").strip()
    if not company_uuid or not identity:
        return None
    key = (str(company_uuid), "uuid" if user_uuid else "extension", identity)
    now = time.time()
    if key in _user_policy_cache and (now - _user_policy_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _user_policy_cache[key]
    try:
        conn = get_db()
        with conn.cursor() as cur:
            if user_uuid:
                cur.execute("""
                    SELECT uuid, site_uuid, settings FROM users
                    WHERE company_uuid = %s AND uuid = %s AND deleted_at IS NULL LIMIT 1
                """, (company_uuid, user_uuid))
            else:
                cur.execute("""
                    SELECT uuid, site_uuid, settings FROM users
                    WHERE company_uuid = %s AND extension = %s
                      AND status = 'ACTIVE' AND deleted_at IS NULL LIMIT 1
                """, (company_uuid, extension))
            row = cur.fetchone()
        if row:
            row["settings"] = _as_object(row.get("settings"))
    except Exception as e:
        log("error", "central user policy lookup failed, using company/office policy: %s" % e,
            company=company_uuid, user=user_uuid, extension=extension)
        return None
    _user_policy_cache[key] = row
    _user_policy_time[key] = now
    return row


def voicemail_pin_rollout(company_uuid):
    """The central staged-enforcement state for one company.

    No row, an unavailable table or a read failure is deliberately optional.
    Mandatory enforcement is therefore impossible until an administrator has
    explicitly saved a dated policy in the central database.
    """
    key = str(company_uuid or "").strip()
    default = {"required": False, "active": False, "enforce_after": None, "version": 0}
    if not key:
        return default
    now = time.time()
    if key in _voicemail_pin_rollout_cache and (
            now - _voicemail_pin_rollout_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _voicemail_pin_rollout_cache[key]
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT required, enforce_after, version,
                       (required = 1 AND enforce_after IS NOT NULL
                        AND enforce_after <= NOW()) AS active
                FROM voicemail_pin_rollout_policies
                WHERE company_uuid = %s LIMIT 1
            """, (key,))
            row = cur.fetchone()
        if not row:
            value = default
        else:
            scheduled = row.get("enforce_after")
            value = {
                "required": bool(row.get("required")),
                "active": bool(row.get("active")),
                "enforce_after": scheduled.isoformat() if hasattr(scheduled, "isoformat") else None,
                "version": int(row.get("version") or 0),
            }
    except Exception as e:
        if _mysql_error_code(e) == MYSQL_NO_SUCH_TABLE:
            log("info", "voicemail PIN rollout table not installed; enforcement remains optional")
        else:
            log("error", "voicemail PIN rollout lookup failed; enforcement remains optional: %s" % e,
                company=key)
        value = default
    _voicemail_pin_rollout_cache[key] = value
    _voicemail_pin_rollout_time[key] = now
    return value


def company_voicemail_pin_min_length(company_uuid):
    """Configured company minimum, clamped to the supported 4-10 digits."""
    try:
        db_name = company_db_name(company_uuid)
        policies = _as_object(company_section(db_name, "company_policies")) if db_name else {}
        raw = _as_object(policies.get("voicemail")).get("min_pin_length")
        length = int(round(float(raw))) if raw not in (None, "") else 4
        return max(4, min(10, length))
    except Exception as e:
        log("error", "voicemail PIN minimum lookup failed, using 4 digits: %s" % e,
            company=company_uuid)
        return 4


# MCM_C14_SWITCH_POLICY_PARITY: the PIN rule resolved the way the server resolves it.
# The twin of resolvePinPolicy in backend-patches/c10-voicemail-levels/src/
# voicemailPinRules.js: the office's rule wins outright where there is one, the
# company's otherwise, and the rule is never optional - there is no apply flag
# and no lock flag on it, because a PIN rule that a person could switch off is
# not a rule. NEAREST wins, not strictest: an office may except itself
# downwards, which is C10's acceptance test 1.
PIN_LENGTH_FLOOR = 4
PIN_LENGTH_CEILING = 10
PIN_POLICY_KEYS = ("min_length", "no_repeats", "no_sequences",
                   "expiry_days", "lockout_attempts")
DEFAULT_PIN_RULE = {"min_length": PIN_LENGTH_FLOOR,
                    "no_repeats": False, "no_sequences": False}


def _c14_clamped_int(value, low, high):
    """`clampedInt` from voicemailPinRules.js, exactly: None for anything that
    is not a finite number, otherwise floored into the window."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    floored = int(math.floor(number))
    if floored < low:
        return low
    if floored > high:
        return high
    return floored


def _c14_pin_rule_from(node):
    """One stored pin_policy node as a rule, or None when the level states no
    rule. `readPinPolicy`'s own test: a node with none of the five keys is not
    a rule, and a rule with no usable min_length falls to the floor."""
    node = _as_object(node)
    if not any(key in node for key in PIN_POLICY_KEYS):
        return None
    minimum = _c14_clamped_int(node.get("min_length"),
                              PIN_LENGTH_FLOOR, PIN_LENGTH_CEILING)
    return {
        "min_length": minimum if minimum else PIN_LENGTH_FLOOR,
        "no_repeats": node.get("no_repeats") is True,
        "no_sequences": node.get("no_sequences") is True,
    }


def effective_voicemail_pin_rule(company_uuid, db_name=None, site_uuid=None):
    """(rule, source) for this person. source is "office", "company" or
    "default".

    Every lookup failure falls back to exactly today's answer - the company
    minimum - and says so once. A PIN rule must never raise into a call.
    """
    try:
        office = _c14_pin_rule_from(
            _as_object(site_policy_section(company_uuid, site_uuid, "voicemail_pin")
                       ).get("pin_policy"))
        if office:
            return office, "office"
        if db_name:
            stored = _c14_pin_rule_from(
                _as_object(company_section(db_name, "voicemail_pin")).get("pin_policy"))
            if stored:
                return stored, "company"
    except Exception as e:
        log("error", "voicemail PIN rule lookup failed, using the company minimum: %s" % e,
            company=company_uuid, site=site_uuid)
    rule = dict(DEFAULT_PIN_RULE)
    rule["min_length"] = company_voicemail_pin_min_length(company_uuid)
    return rule, "company"


def _c14_pin_repeated(pin):
    return len(pin) > 1 and len(set(pin)) == 1


def _c14_pin_sequence(pin):
    if len(pin) < 3:
        return False
    steps = [ord(pin[i]) - ord(pin[i - 1]) for i in range(1, len(pin))]
    return all(s == 1 for s in steps) or all(s == -1 for s in steps)


def voicemail_pin_weak(pin, rule=None, minimum_length=PIN_LENGTH_FLOOR):
    """True when this configured PIN does not satisfy the rule in force. The
    same order of refusals as `checkPin` on the server, minus the digits and
    ceiling tests, which voicemail_pin_digest has already made."""
    rule = rule if isinstance(rule, dict) else {}
    minimum = _c14_clamped_int(rule.get("min_length", minimum_length),
                               PIN_LENGTH_FLOOR, PIN_LENGTH_CEILING) or PIN_LENGTH_FLOOR
    if len(pin) < minimum:
        return True
    if rule.get("no_repeats") is True and _c14_pin_repeated(pin):
        return True
    if rule.get("no_sequences") is True and _c14_pin_sequence(pin):
        return True
    return False


def voicemail_pin_digest(company_uuid, user_uuid, minimum_length=4, rule=None):
    """Return a peppered digest for a configured numeric mailbox PIN.

    The clear PIN never enters dialplan XML or a FreeSWITCH log. Existing users
    without a PIN keep the historical no-challenge path until they save one;
    rollout can therefore happen without assigning a shared default or locking
    the whole estate out of voicemail.
    """
    record = user_policy_record(company_uuid, user_uuid=user_uuid)
    settings = _as_object((record or {}).get("settings"))
    voicemail = _as_object(settings.get("voicemail_pin"))
    pin = str(voicemail.get("value") or "").strip()
    if not pin:
        return None, "not-configured"
    if not re.fullmatch(r"[0-9]{4,10}", pin):
        return None, "invalid-format"
    # MCM_C14_SWITCH_POLICY_PARITY: length, and the rest of the rule in force with it.
    state = "configured-weak" if voicemail_pin_weak(pin, rule, minimum_length) else "configured"
    try:
        with open(VOICEMAIL_PIN_PEPPER_FILE, "r", encoding="utf-8") as handle:
            pepper = handle.read().strip()
    except Exception as e:
        log("error", "voicemail PIN pepper unavailable; challenge disabled: %s" % e,
            company=company_uuid, user=user_uuid)
        return None, "pepper-unavailable"
    if len(pepper) < 32:
        log("error", "voicemail PIN pepper is too short; challenge disabled",
            company=company_uuid, user=user_uuid)
        return None, "pepper-invalid"
    digest = hashlib.md5((pepper + ":" + pin).encode("utf-8")).hexdigest()
    return digest, state


def resolve_policy_node(company_node, office_node, user_node):
    """Resolve one section exactly like SettingsHierarchyService.

    Returns (value, source, locked_by). A lock without apply preserves the
    stored lower-scope value but makes it read-only; company locks outrank the
    office, and otherwise user > office > company.
    """
    company_apply, company_locked = _rule_flags(company_node)
    office_apply, office_locked = _rule_flags(office_node)
    value, source, locked_by = None, "none", None

    if company_apply and company_node is not None:
        value, source = company_node, "company"

    if company_locked:
        locked_by = "company"
        if source == "none" and user_node is not None:
            value, source = user_node, "user"
    else:
        if office_apply and office_node is not None:
            value, source = office_node, "office"
        if office_locked:
            locked_by = "office"
            if source == "none" and user_node is not None:
                value, source = user_node, "user"
        elif user_node is not None:
            value, source = user_node, "user"
    # MCM_C14_SWITCH_POLICY_PARITY: a lock asserts NO value. Where the level that locked
    # applied none of its own, the person's own value stands and is frozen.
    if locked_by is not None and source != locked_by and user_node is not None:
        value, source = user_node, "user"
    return value, source, locked_by


def effective_policy_node(db_name, company_uuid, site_uuid, section, user_node=None):
    company_node = company_section(db_name, section) if db_name else None
    office_node = site_policy_section(company_uuid, site_uuid, section)
    # Backward compatibility for locations saved before site_policy_sections.
    if office_node is None and section == "operational_hours" and db_name and site_uuid:
        legacy = _as_object(company_section(db_name, "site_hours"))
        candidate = legacy.get(str(site_uuid)) if isinstance(legacy, dict) else None
        office_node = candidate if isinstance(candidate, dict) else None
    return resolve_policy_node(company_node, office_node, user_node)


RING_SECONDS_DEFAULT = 30
RING_SECONDS_MIN = 5
RING_SECONDS_MAX = 120

_ring_cache = {}
_ring_cache_time = {}


def company_ring_seconds(db_name, company_uuid, fallback=RING_SECONDS_DEFAULT):
    """How long a phone should ring for this company, or the current default.

    Read from the same reserved settings record the calling rules come from.
    Anything missing, unreadable or out of range returns the number that was
    hardcoded before this existed - a phone ringing for the usual time is
    today's behaviour, while one ringing for no time at all would be a new
    fault introduced by a setting nobody checked.
    """
    key = "%s:%s" % (db_name, company_uuid)
    now = time.time()
    if key in _ring_cache and (now - _ring_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _ring_cache[key]

    seconds = fallback
    try:
        if db_name:
            block = _as_object(company_section(db_name, "company_ring_time"))
            value = int(block.get("seconds") or 0)
            if RING_SECONDS_MIN <= value <= RING_SECONDS_MAX:
                seconds = value
    except Exception as e:
        log("error", "ring time lookup failed, using the default: %s" % e)
        return fallback

    _ring_cache[key] = seconds
    _ring_cache_time[key] = now
    return seconds


_licence_count_cache = {}
_licence_count_cache_time = {}


def company_licence_count(company_uuid):
    """How many licences this customer has bought, or None if it cannot be read.

    Concurrency follows licences, not numbers. Three licences answer four calls
    at once; a phone line bought without a licence adds nothing. The figure is
    `companies.licenses`: it is what the customer is shown as "purchased" and
    what the API raises on every licence purchase, so the switch and the bill
    agree.

    None is not zero. A read that fails must leave the call unlimited rather
    than limited to nothing, so the failure path returns None and the caller
    then adds no limit at all. A company with no licences at all still gets
    the spare channel, exactly as a company with no numbers did before.
    """
    uuid = str(company_uuid or "").strip()
    if not uuid:
        return None

    now = time.time()
    if uuid in _licence_count_cache and (now - _licence_count_cache_time.get(uuid, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _licence_count_cache[uuid]

    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute(
                "SELECT licenses FROM companies WHERE uuid = %s",
                (uuid,),
            )
            row = cur.fetchone() or {}
            count = int(row.get("licenses") or 0)
    except Exception as e:
        log("error", "licence count lookup failed, call left unlimited: %s" % e)
        return None

    _licence_count_cache[uuid] = count
    _licence_count_cache_time[uuid] = now
    return count


OPERATIONAL_HOURS_OPEN = "open"
OPERATIONAL_HOURS_CLOSED = "closed"
OPERATIONAL_HOURS_UNKNOWN = "unknown"

_HOURS_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]

_hours_cache = {}
_hours_cache_time = {}


def _parse_hhmm(text):
    """"09:30" -> 570 minutes past midnight. None if it is not a time."""
    if not isinstance(text, str):
        return None
    parts = text.strip().split(":")
    if len(parts) != 2:
        return None
    try:
        hours, minutes = int(parts[0]), int(parts[1])
    except (TypeError, ValueError):
        return None
    if not (0 <= hours <= 23 and 0 <= minutes <= 59):
        return None
    return hours * 60 + minutes


# A range longer than this is read as a typo rather than a year-long closure,
# and only its first day is taken. Nobody shuts a phone line for two years by
# intent, but a mistyped year turns one day into exactly that.
HOLIDAY_RANGE_LIMIT_DAYS = 366


def _one_date(value):
    """"2026-12-25" -> a date. None if it is not one.

    Ten characters minimum, so a time ("09:00") or an extension ("1001") is
    refused rather than half-parsed.
    """
    if not isinstance(value, str):
        return None
    text = value.strip()
    if len(text) < 10:
        return None
    try:
        return datetime.date.fromisoformat(text[:10])
    except ValueError:
        return None


def _holiday_dates(holidays):
    """Every day the company has declared closed.

    Returns two sets: the exact dates, and the (month, day) pairs of holidays
    marked as repeating every year, which are matched whatever the year is.

    A holiday is stored as a range - `from` and `to`, the same date twice for a
    single day - and that is the shape every screen in the portal writes, and
    always has. `value` is deliberately NOT read as a day: on a stored holiday
    that key holds the action's value, an extension number. Reading it as a date
    is what made every holiday miss.

    Anything unreadable is skipped. A holiday nobody can parse must not turn
    into a closed day by accident: the cost of a wrong "closed" is a real caller
    sent to voicemail on a working day, and nobody finds out until a customer
    complains.
    """
    exact = set()
    yearly = set()
    # holiday_hours: reduced opening hours on a holiday. day -> (start, end)
    # minutes for entries that carry `open_from`/`open_until`; exact dates and
    # (month, day) pairs share one dict because the two key shapes never clash.
    hours_by_day = {}
    if not isinstance(holidays, list):
        return exact, yearly, hours_by_day

    for entry in holidays:
        repeats = False
        span_hours = None
        if isinstance(entry, str):
            start = _one_date(entry)
            end = start
        elif isinstance(entry, dict):
            h_start = _parse_hhmm(entry.get("open_from"))
            h_end = _parse_hhmm(entry.get("open_until"))
            if h_start is not None and h_end is not None and h_start != h_end:
                span_hours = (h_start, h_end)
            start = None
            for key in ("from", "date", "day", "start"):
                start = _one_date(entry.get(key))
                if start:
                    break
            end = None
            for key in ("to", "till", "end"):
                end = _one_date(entry.get(key))
                if end:
                    break
            repeats = bool(entry.get("repeats_yearly"))
        else:
            continue

        if start is None:
            continue
        if end is None or end < start:
            end = start
        span = (end - start).days
        if span > HOLIDAY_RANGE_LIMIT_DAYS:
            span = 0

        for offset in range(span + 1):
            day = start + datetime.timedelta(days=offset)
            if repeats:
                yearly.add((day.month, day.day))
                if span_hours:
                    hours_by_day[(day.month, day.day)] = span_hours
            else:
                exact.add(day)
                if span_hours:
                    hours_by_day[day] = span_hours

    return exact, yearly, hours_by_day


def business_hours_state(operational_hours, now_utc=None):
    """Is the company open right now: "open", "closed", or "unknown".

    The third answer carries the weight. A company with no hours set, a
    timezone that will not resolve, or times that will not parse must not be
    guessed at - guessing "closed" sends a real caller to voicemail during
    business hours and nobody finds out until a customer complains. Every
    uncertain case answers "unknown", and the caller connects as it does today.
    """
    settings = _as_object(operational_hours)
    if not settings:
        return OPERATIONAL_HOURS_UNKNOWN

    if now_utc is None:
        now_utc = datetime.datetime.now(datetime.timezone.utc)
    if now_utc.tzinfo is None:
        now_utc = now_utc.replace(tzinfo=datetime.timezone.utc)

    # The company clock, when there is one. A whole-day holiday only needs to
    # know today's date, so an unusable timezone falls back to UTC rather than
    # abandoning the check; the weekly times below are a different matter and
    # still refuse to run without a real one.
    tz_name = str((_as_object(_as_object(settings.get("regional")).get("timezone"))).get("value") or "").strip()
    tz = None
    if tz_name and ZoneInfo is not None:
        try:
            tz = ZoneInfo(tz_name)
        except Exception:
            tz = None
    local = now_utc.astimezone(tz or datetime.timezone.utc)

    # First, before any schedule. A holiday is the owner saying "we are shut
    # that day", and that beats the weekly timetable, beats "open 24 hours",
    # and holds even for a company that never filled a timetable in.
    today = local.date()
    exact_holidays, yearly_holidays, holiday_hours = _holiday_dates(settings.get("holidays"))
    if today in exact_holidays or (today.month, today.day) in yearly_holidays:
        # A holiday with reduced hours is open inside them and shut outside;
        # one without any closes the day, as it always has. Judged on the
        # schedule's own clock (UTC when it has none), like the date above.
        reduced = holiday_hours.get(today) or holiday_hours.get((today.month, today.day))
        if reduced:
            h_start, h_end = reduced
            h_minutes = local.hour * 60 + local.minute
            if h_start < h_end:
                return OPERATIONAL_HOURS_OPEN if h_start <= h_minutes < h_end else OPERATIONAL_HOURS_CLOSED
            return OPERATIONAL_HOURS_OPEN if (h_minutes >= h_start or h_minutes < h_end) else OPERATIONAL_HOURS_CLOSED
        return OPERATIONAL_HOURS_CLOSED

    kind = str(settings.get("type") or "").strip().lower()
    if not kind:
        return OPERATIONAL_HOURS_UNKNOWN
    if kind in ("24_hours", "24hours", "24"):
        return OPERATIONAL_HOURS_OPEN
    if kind != "weekly":
        return OPERATIONAL_HOURS_UNKNOWN

    if tz is None:
        return OPERATIONAL_HOURS_UNKNOWN

    day = _as_object(_as_object(settings.get("value")).get(_HOURS_DAYS[local.weekday()]))
    if not day:
        return OPERATIONAL_HOURS_UNKNOWN
    if not day.get("open"):
        return OPERATIONAL_HOURS_CLOSED

    minutes = local.hour * 60 + local.minute

    # Multiple open periods in one day (e.g. 09:00-12:00 and 13:00-17:00). When
    # the day carries a `periods` list, the day is open if NOW falls in ANY of
    # them; a period that will not parse is skipped rather than closing the day.
    # No `periods` means fall through to the single start/end below, so a day
    # that never used split hours is evaluated exactly as before.
    periods = day.get("periods")
    if isinstance(periods, list) and periods:
        for period in periods:
            if not isinstance(period, dict):
                continue
            p_start = _parse_hhmm(period.get("start"))
            p_end = _parse_hhmm(period.get("end"))
            if p_start is None or p_end is None or p_start == p_end:
                continue
            if p_start < p_end:
                if p_start <= minutes < p_end:
                    return OPERATIONAL_HOURS_OPEN
            elif minutes >= p_start or minutes < p_end:
                return OPERATIONAL_HOURS_OPEN
        return OPERATIONAL_HOURS_CLOSED

    start = _parse_hhmm(day.get("start"))
    end = _parse_hhmm(day.get("end"))
    if start is None or end is None or start == end:
        return OPERATIONAL_HOURS_UNKNOWN
    if start < end:
        return OPERATIONAL_HOURS_OPEN if start <= minutes < end else OPERATIONAL_HOURS_CLOSED
    # end before start means the day runs past midnight, e.g. 22:00 to 06:00.
    return OPERATIONAL_HOURS_OPEN if (minutes >= start or minutes < end) else OPERATIONAL_HOURS_CLOSED


def company_operational_hours(db_name):
    """The company's opening hours, from the same reserved settings record the
    ring time and calling rules come from. Cached briefly, because this sits on
    the path of every inbound call. Any failure returns nothing, which the
    caller reads as "unknown" and therefore as today's behaviour."""
    if not db_name:
        return {}
    now = time.time()
    if db_name in _hours_cache and (now - _hours_cache_time.get(db_name, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _hours_cache[db_name]

    hours = {}
    try:
        hours = dict(_as_object(company_section(db_name, "operational_hours")))
        # Company > Holidays keeps its list under its own key, separate from
        # the holidays typed into the opening-hours dialog. Both are the
        # company saying "we are shut on this day", so both are honoured and
        # neither overwrites the other. It is its own section in the new
        # table, just as it was its own key on the template row.
        declared = company_section(db_name, "company_holidays")
        declared_items = declared.get("items") if isinstance(declared, dict) else declared
        if isinstance(declared_items, list) and declared_items:
            existing = hours.get("holidays")
            hours["holidays"] = (existing if isinstance(existing, list) else []) + declared_items
    except Exception as e:
        log("error", "opening hours lookup failed, treating as unknown: %s" % e)
        return {}

    _hours_cache[db_name] = hours
    _hours_cache_time[db_name] = now
    return hours


# MCM_C4_OFFICE_HOURS: the office's own clock. The office policy contract in
# default-api refuses a `regional` key on purpose, so the schedule lives in
# site_policy_sections and the timezone lives on the sites row. Nothing joined
# them, which left every weekly office schedule permanently "unknown".
_site_tz_cache = {}
_site_tz_time = {}


def site_timezone(site_uuid):
    """The IANA zone saved on the location record, or "" if it has none."""
    site_uuid = str(site_uuid or "").strip()
    if not site_uuid:
        return ""
    now = time.time()
    if site_uuid in _site_tz_cache and (now - _site_tz_time.get(site_uuid, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _site_tz_cache[site_uuid]
    zone = ""
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT timezone FROM sites WHERE uuid = %s AND deleted_at IS NULL LIMIT 1",
                        (site_uuid,))
            row = cur.fetchone() or {}
        zone = str(row.get("timezone") or "").strip()
    except Exception as e:
        log("error", "office clock lookup failed, treating as unknown: %s" % e, site=site_uuid)
        return ""
    _site_tz_cache[site_uuid] = zone
    _site_tz_time[site_uuid] = now
    return zone


# site_hours: a location's own opening hours (Company > Locations > management).
_site_hours_cache = {}
_site_hours_time = {}


def site_operational_hours(db_name, site_uuid):
    """The opening hours a location keeps for itself, or {} when it has none.

    Stored on the company record as section "site_hours", one block per
    site_uuid in the same shape as the company block, so business_hours_state
    reads it unchanged. {} answers "unknown" there, and unknown never diverts,
    so a location that never set hours is judged exactly as before."""
    site_uuid = str(site_uuid or "").strip()
    if not db_name or not site_uuid:
        return {}
    key = "%s:%s" % (db_name, site_uuid)
    now = time.time()
    if key in _site_hours_cache and (now - _site_hours_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _site_hours_cache[key]
    hours = {}
    try:
        section = _as_object(company_section(db_name, "site_hours"))
        block = section.get(site_uuid) if isinstance(section, dict) else None
        hours = dict(block) if isinstance(block, dict) else {}
    except Exception as e:
        log("error", "location hours lookup failed, treating as unknown: %s" % e, site=site_uuid)
        hours = {}
    _site_hours_cache[key] = hours
    _site_hours_time[key] = now
    return hours


_effective_hours_cache = {}
_effective_hours_time = {}


def effective_operational_hours(db_name, company_uuid, site_uuid=None,
                                user_uuid=None, extension=None, with_source=False):
    """Opening hours after company -> office -> user resolution.

    Empty means unknown and therefore keeps calls flowing, matching the
    existing safety rule for malformed or unavailable hours.
    """
    key = (str(db_name), str(company_uuid), str(site_uuid),
           str(user_uuid or ""), str(extension or ""))
    now = time.time()
    if key in _effective_hours_cache and (now - _effective_hours_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        cached_hours, cached_source = _effective_hours_cache[key]
        return (cached_hours, cached_source) if with_source else cached_hours
    try:
        user = user_policy_record(company_uuid, user_uuid=user_uuid, extension=extension)
        resolved_site = site_uuid or (user.get("site_uuid") if user else None)
        user_node = _as_object(user.get("settings")).get("operational_hours") if user else None
        node, source, locked_by = effective_policy_node(
            db_name, company_uuid, resolved_site, "operational_hours", user_node)
        hours = dict(node) if isinstance(node, dict) else {}
        # MCM_C4_OFFICE_HOURS: join the schedule to the office clock. Without
        # this a weekly office schedule answers "unknown" for ever and never
        # diverts a single call.
        if hours and not _as_object(_as_object(hours.get("regional")).get("timezone")).get("value"):
            zone = site_timezone(resolved_site)
            if zone:
                hours["regional"] = {"timezone": {"value": zone, "label": zone}}
        log("info", "operational-hours policy resolved", company=company_uuid,
            site=resolved_site, user=(user or {}).get("uuid"), source=source,
            locked_by=locked_by)
    except Exception as e:
        log("error", "effective opening hours failed, treating as unknown: %s" % e,
            company=company_uuid, site=site_uuid)
        return ({}, "none") if with_source else {}
    _effective_hours_cache[key] = (hours, source)
    _effective_hours_time[key] = now
    return (hours, source) if with_source else hours


# line_hours: a number's and a menu's own hours are honoured

def number_operational_hours(forward_actions):
    """The opening hours saved on the number itself, or {} if it keeps none.

    Numbers > call handling stores them under `condition.operational_hours`,
    in the same shape as the company block, so `business_hours_state` reads
    them unchanged. Anything missing or malformed is {}, which that function
    answers "unknown" - and unknown never diverts a call.
    """
    try:
        hours = _as_object(_as_object(_as_object(forward_actions).get("condition")).get("operational_hours"))
    except Exception:
        return {}
    return hours if isinstance(hours, dict) else {}


def closed_hour_action_route(operational_hours):
    """Where a line sends callers while it is shut, or None.

    Read off the `closed_hour_action` block that the number, menu and queue
    screens all save in the same shape. Only an action that is switched on
    AND has both a type and a value counts: a type with no value is not a
    destination, and sending a call at one drops it. The result is shaped
    like a call_handling block (`type`, `value`, `label`, `name`) so the
    route-type branches below can read it exactly as they read the number's
    own routing.
    """
    action = _as_object(_as_object(operational_hours).get("closed_hour_action"))
    if not isinstance(action, dict) or not action.get("enabled"):
        return None
    kind = str(action.get("type") or "").strip().upper()
    value = str(action.get("value") or "").strip()
    if not kind or not value:
        return None
    label = str(action.get("value_label") or "")
    return {"type": kind, "value": value, "label": label, "name": label}


_ivr_hours_cache = {}
_ivr_hours_cache_time = {}


def ivr_operational_hours(db_name, ivr_uuid):
    """A menu's own opening hours, from `ivrs.settings.operational_hours`.

    Cached briefly per (database, menu), because this runs on the path of
    every call into a menu. Missing, unreadable or unreachable all return {},
    which the caller reads as "unknown" and therefore as today's behaviour:
    the menu runs.
    """
    uuid = str(ivr_uuid or "").strip()
    if not db_name or not uuid:
        return {}
    key = (db_name, uuid)
    now = time.time()
    if key in _ivr_hours_cache and (now - _ivr_hours_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _ivr_hours_cache[key]

    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT settings FROM `%s`.ivrs WHERE uuid = %%s LIMIT 1" % db_name, (uuid,))
            row = cur.fetchone() or {}
        hours = _as_object(_as_object(row.get("settings")).get("operational_hours"))
        if not isinstance(hours, dict):
            hours = {}
    except Exception as e:
        log("error", "menu hours lookup failed, treating the menu as open: %s" % e, db=db_name, ivr=uuid)
        return {}

    _ivr_hours_cache[key] = hours
    _ivr_hours_cache_time[key] = now
    return hours


# person_rules: a person's own call rules reach direct calls to them
#
# Read off the person's own row: `settings.operational_hours` (Preferences),
# `call_forwarding` (My Phone / the admin Call Rules drawer) and `greetings`
# (Greetings). Applied to DIRECT calls only - the EXTENSION route - never to a
# queue call. Cached per (company, extension) because this runs on the path of
# every call to a person.
_person_cache = {}
_person_cache_time = {}

# The destination types the route chain below the hook knows how to run.
PERSON_ROUTE_TYPES = ("VOICEMAIL", "EXTENSION", "PHONE", "QUEUE", "IVR", "HANGUP")
# The ones that can also run AFTER a failed bridge, from inside the same
# extension. A queue or a menu needs the answer/script sequence of its own
# branch; a carrier leg needs a provider lookup. Those are rerouted before the
# ring (forward-all, do-not-disturb, closed) but not after it.
PERSON_AFTER_RING_TYPES = ("VOICEMAIL", "EXTENSION", "PHONE", "QUEUE", "IVR", "HANGUP")
# What a stored value may look like: an extension, a uuid, a Mongo id, an
# E.164 number. build_internal_xml does not escape attribute values, so
# anything else is refused rather than passed into the document.
_PERSON_VALUE_RE = re.compile(r"^[A-Za-z0-9+_.@-]{1,64}$")


# person_states: a person who is not ACTIVE, or is removed, does not ring
#
# Suspended (status SUSPENDED), invited but not yet accepted (PENDING) and
# removed (deleted_at set - a soft delete leaves status ACTIVE) people must
# not be rung. Read here, once per person per CALLING_RULES_CACHE_SECONDS.
# None means "no such person, no status on the row, or the read failed" and
# must leave the call exactly as it is today.
_person_state_cache = {}
_person_state_time = {}

PERSON_STATE_ACTIVE = "ACTIVE"


def person_state_of(row):
    """The state a users row is in, as the product names it. Pure."""
    if not row:
        return None
    if row.get("deleted_at"):
        return "REMOVED"
    status = str(row.get("status") or "").strip().upper()
    if not status:
        # No status at all is not a decision. Ring as today rather than
        # silently diverting a person whose row is merely odd.
        return None
    if status == PERSON_STATE_ACTIVE:
        return PERSON_STATE_ACTIVE
    if status == "PENDING":
        return "PENDING"
    return "SUSPENDED"


def person_switch_state(company_uuid, extension):
    ext = str(extension or "").strip()
    if not company_uuid or not ext:
        return None
    key = (company_uuid, ext)
    now = time.time()
    if key in _person_state_cache and (now - _person_state_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _person_state_cache[key]
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT status, deleted_at FROM users
                WHERE company_uuid = %s AND extension = %s
                LIMIT 1
            """, (company_uuid, ext))
            row = cur.fetchone()
    except Exception as e:
        log("error", "person state lookup failed, ringing as today: %s" % e,
            company=company_uuid, extension=ext)
        return None
    state = person_state_of(row)
    _person_state_cache[key] = state
    _person_state_time[key] = now
    return state


def person_record(company_uuid, extension):
    """The person's stored rules: {"settings", "call_forwarding", "greetings"}
    each parsed to an object, or None where there is no such person or the
    read failed. None must always mean "what happens today".
    """
    ext = str(extension or "").strip()
    if not company_uuid or not ext:
        return None
    key = (company_uuid, ext)
    now = time.time()
    # Direct-call rules must be read after each save: a TTL cache here allowed
    # the next call to ring for five seconds after DND was confirmed enabled.
    # Retain the diagnostic cache below, but never use it to route a new call.
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT settings, call_forwarding, greetings FROM users
                WHERE company_uuid = %s AND extension = %s AND status = 'ACTIVE'
                LIMIT 1
            """, (company_uuid, ext))
            row = cur.fetchone()
    except Exception as e:
        # Not cached: the next call tries again, and until then rings as today.
        log("error", "person rules lookup failed, ringing as today: %s" % e,
            company=company_uuid, extension=ext)
        return None
    record = None
    if row:
        record = {}
        for column in ("settings", "call_forwarding", "greetings"):
            value = _as_object(row.get(column))
            record[column] = value if isinstance(value, dict) else {}
    # "No such person" is cached too - it costs a query per call otherwise.
    _person_cache[key] = record
    _person_cache_time[key] = now
    return record


def _person_value(value):
    text = str(value or "").strip()
    return text if _PERSON_VALUE_RE.match(text) else ""


def _person_dict(value):
    """A stored block as a dict, or {} - a list, a number or bad JSON where an
    object was expected is "nothing set", not an error."""
    value = _as_object(value)
    return value if isinstance(value, dict) else {}


def person_route(action, own_ext, allowed=PERSON_ROUTE_TYPES):
    """A stored destination block {type, value, enabled, personal, ...} as a
    route {"type", "value", "label", "name"} the branch chain can run, or
    None. Only a block that is switched on AND has a known type AND a value
    counts. Two things the screens do are read back: a VOICEMAIL block marked
    `personal` may carry an empty value and means the person's own voicemail;
    a HANGUP block needs no value at all.
    """
    action = _person_dict(action)
    if not action.get("enabled"):
        return None
    kind = str(action.get("type") or "").strip().upper()
    if kind not in allowed:
        return None
    value = _person_value(action.get("value"))
    if not value and kind == "VOICEMAIL" and action.get("personal"):
        value = _person_value(own_ext)
    if not value and kind == "HANGUP":
        value = "HANGUP"
    if not value:
        return None
    label = str(action.get("value_label") or action.get("label") or action.get("name") or "")
    return {"type": kind, "value": value, "label": label, "name": label}


def _own_voicemail(own_ext):
    return {"type": "VOICEMAIL", "value": own_ext, "label": "", "name": ""}


# The presence menu in the header writes one of these onto the person's
# call_forwarding record as `status`. "online" (and anything unrecognised)
# means the phone rings as normal.
PRESENCE_DND = "dnd"
PRESENCE_BUSY = "busy"


def person_presence(forwarding):
    """What the person has set themselves to. '' when they have set nothing."""
    return str((forwarding or {}).get("status") or "").strip().lower()


def person_ring_seconds(forwarding, own_ext, company_seconds):
    """The shorter of the person's own ring time and the company's.

    The person's is the longest `timeout` among their own ACTIVE device rows
    (`value` == their extension; colleague rows are somebody else's phone)
    held to RING_SECONDS_MIN..MAX. One bridge rings every device at once, so
    the device that asked for the most time gets it - an under-ring loses a
    call, an over-ring does not. Returns (seconds, person_seconds or None).
    """
    incoming = _person_dict(_person_dict(forwarding).get("incoming_calls"))
    devices = incoming.get("device_options")
    longest = None
    if isinstance(devices, list):
        for row in devices:
            if not isinstance(row, dict) or not row.get("status"):
                continue
            if str(row.get("value") or "").strip() != own_ext:
                continue
            try:
                seconds = int(str(row.get("timeout") or "").strip())
            except (TypeError, ValueError):
                continue
            if not (RING_SECONDS_MIN <= seconds <= RING_SECONDS_MAX):
                continue
            if longest is None or seconds > longest:
                longest = seconds
    if longest is None:
        return company_seconds, None
    return min(longest, company_seconds), longest


# ---------------------------------------------------------------------------
# How long a queue's agent legs ring (patch_queue_member_ring.py)
# ---------------------------------------------------------------------------
#
# callcenter-queue.lua rang every agent for a fixed 45 s unless the queue
# member row carried its own `timeout`. A person's own ring time (their Call
# Rules device timeout, the figure person_ring_seconds gives a direct call)
# never reached the queue leg, and the queue's per-attempt limit
# (settings.member_ring_timeout) was exported for campaign calls only. Two
# variables now travel with the caller into the script:
#   cc_member_ring=<ext>:<seconds>,...   each member's own ring time, when set
#   cc_call_timeout=<seconds>            the queue's per-attempt limit, when set
# The script takes the shortest figure it has for each leg and keeps its 45 s
# when nothing is set anywhere. Any failure here sets neither variable.

QUEUE_MEMBER_RING_VARIABLE = "cc_member_ring"
QUEUE_ATTEMPT_VARIABLE = "cc_call_timeout"
QUEUE_MEMBER_RING_CACHE_SECONDS = 30
_member_ring_cache = {}
_member_ring_cache_time = {}


def queue_member_ring_actions(queue_id, db_name, company_uuid):
    """Set actions for the queue's per-attempt limit and each member's own
    ring time; [] whenever anything is missing or fails, so the script rings
    exactly as today."""
    try:
        return _queue_member_ring_actions(queue_id, db_name, company_uuid)
    except Exception as e:
        log("warn", "queue member ring lookup failed, ringing as today: %s" % e, queue=queue_id)
        return []


def _queue_member_ring_actions(queue_id, db_name, company_uuid):
    key = (str(queue_id or ""), str(company_uuid or ""))
    now = time.time()
    if key in _member_ring_cache and (now - _member_ring_cache_time.get(key, 0)) < QUEUE_MEMBER_RING_CACHE_SECONDS:
        return list(_member_ring_cache[key])
    actions = []
    doc = queue_member_document(queue_id)
    if doc:
        attempt = campaign_queue_timing(doc, "member_ring_timeout", 0)
        if attempt > 0:
            actions.append({"application": "set", "data": "%s=%d" % (QUEUE_ATTEMPT_VARIABLE, attempt)})
        pairs = member_ring_pairs(member_extensions(doc), company_uuid)
        if pairs:
            actions.append({"application": "set", "data": "%s=%s" % (QUEUE_MEMBER_RING_VARIABLE, ",".join(pairs))})
    _member_ring_cache[key] = list(actions)
    _member_ring_cache_time[key] = now
    return actions


def queue_member_document(queue_id):
    """The queue's member extensions and per-attempt limit, or None."""
    key = str(queue_id or "").strip()
    if not key:
        return None
    from queue_media import _queues_collection
    from bson import ObjectId
    collection = _queues_collection()
    if collection is None:
        return None
    return collection.find_one({"_id": ObjectId(key)},
                               {"members.extension": 1, "settings.member_ring_timeout": 1})


def member_extensions(doc):
    """The distinct member extensions on a queue record, sorted. An extension
    that could not be written into the ext:seconds list is left out."""
    exts = set()
    for member in (doc or {}).get("members") or []:
        if not isinstance(member, dict):
            continue
        ext = str(member.get("extension") or "").strip()
        if ext and ":" not in ext and "," not in ext:
            exts.add(ext)
    return sorted(exts)


def member_ring_pairs(extensions, company_uuid):
    """["<ext>:<seconds>", ...] for the members whose Call Rules set a ring
    time for their own devices, read in one query. A member with nothing set
    is left out, so the script uses only the queue's own numbers for them."""
    if not extensions or not company_uuid:
        return []
    conn = get_db()
    marks = ",".join(["%s"] * len(extensions))
    with conn.cursor() as cur:
        cur.execute(
            "SELECT extension, call_forwarding FROM users "
            "WHERE company_uuid = %s AND status = 'ACTIVE' AND extension IN (" + marks + ")",
            [company_uuid] + list(extensions))
        rows = cur.fetchall() or []
    pairs = []
    for row in rows:
        ext = str(row.get("extension") or "").strip()
        # RING_SECONDS_MAX as the "company" figure: the second value returned
        # is then the person's own device timeout, untouched by the company's.
        _, own = person_ring_seconds(_person_dict(row.get("call_forwarding")), ext, RING_SECONDS_MAX)
        if ext and own:
            pairs.append("%s:%d" % (ext, own))
    return sorted(pairs)


def caller_in_blocklist_settings(settings, caller):
    """True when the caller is on this person's own block list, stored at
    settings.blocked_numbers (a list of numbers, or of {"number": ...}). Digit
    variants on both sides so formatting never matters. Unknown caller or empty
    list is False; any error is False (ring as normal)."""
    try:
        raw = settings.get("blocked_numbers") if isinstance(settings, dict) else None
        if not isinstance(raw, list) or not raw:
            return False
        variants = set(_number_variants(caller))
        if not variants:
            return False
        for entry in raw:
            num = entry.get("number") if isinstance(entry, dict) else entry
            if any(v in variants for v in _number_variants(num)):
                return True
        return False
    except Exception:
        return False


def busy_action_route(forwarding, own_ext):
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
    """What this person's own rules say about a direct call to them.

    `internal` is True when the caller is a colleague on this switch, which is
    the only thing that separates Busy from Do not disturb: Busy stops
    colleagues and lets customers through.

    {"reroute": route or None, "rule": the rule that rerouted or None,
     "ring_seconds": int, "person_seconds": int or None,
     "after_ring": route or None, "after_ring_skipped": type or None}

    Never raises: anything unreadable is "no rule", and the caller wraps this
    in its own guard besides.
    """
    plan = {"reroute": None, "rule": None, "ring_seconds": company_seconds,
            "person_seconds": None, "after_ring": None, "after_ring_skipped": None}
    own_ext = _person_value(own_ext)
    if not isinstance(record, dict) or not own_ext:
        return plan
    settings = _person_dict(record.get("settings"))
    forwarding = _person_dict(record.get("call_forwarding"))
    incoming = _person_dict(forwarding.get("incoming_calls"))

    # 0. Presence, set from the header menu and stored on this same record.
    #
    # Checked before forward-all deliberately. Do not disturb is the thing
    # somebody has just clicked, and "forward my calls to my mobile" is still
    # their phone ringing - which is the one thing Do not disturb exists to
    # stop. Busy is narrower by design: it holds back colleagues and lets a
    # customer through, because being busy with work is not the same as being
    # unreachable by the people you are working for.
    presence = person_presence(forwarding)
    if presence == PRESENCE_DND:
        plan["reroute"], plan["rule"] = _own_voicemail(own_ext), "do not disturb"
        return plan
    if presence == PRESENCE_BUSY and internal:
        plan["reroute"], plan["rule"] = _own_voicemail(own_ext), "busy (colleagues only)"
        return plan

    # 0.5 Per-user block list. A caller this person has blocked goes to their own
    # voicemail and never rings them - checked before forward-all so a blocked
    # caller is not sent on to their mobile. Only an outside caller is checked
    # (`caller` is set on the inbound path); a colleague transfer passes none.
    if caller and caller_in_blocklist_settings(settings, caller):
        plan["reroute"], plan["rule"] = _own_voicemail(own_ext), "caller blocked by user"
        return plan

    # 1. Forward all calls - "checked first" on the screen.
    route = person_route(forwarding.get("forward_calls"), own_ext)
    if route and not (route["type"] == "EXTENSION" and route["value"] == own_ext):
        plan["reroute"], plan["rule"] = route, "forward all calls"
        return plan

    # 2. Do not disturb. Stored as a plain true by every screen today; an
    # enabled {type, value} block is read as a destination should one appear.
    dnd = forwarding.get("dnd")
    if dnd is True or (isinstance(dnd, dict) and dnd.get("enabled")):
        route = person_route(dnd, own_ext) if isinstance(dnd, dict) else None
        if not route or (route["type"] == "EXTENSION" and route["value"] == own_ext):
            route = _own_voicemail(own_ext)
        plan["reroute"], plan["rule"] = route, "do not disturb"
        return plan

    # 3. The person's own hours. Same judge as the company's; only a definite
    # "closed" diverts.
    hours = _person_dict(settings.get("operational_hours"))
    if hours and business_hours_state(hours) == OPERATIONAL_HOURS_CLOSED:
        route = (person_route(hours.get("closed_hour_action"), own_ext)
                 or person_route(incoming.get("closed_hour_action"), own_ext))
        if not route or (route["type"] == "EXTENSION" and route["value"] == own_ext):
            route = _own_voicemail(own_ext)
        plan["reroute"], plan["rule"] = route, "personal hours closed"
        return plan

    # 3.5 Already on a call. Call waiting (the default) lets this one ring the
    # person's devices as a second call; the other choice sends it where the
    # person said. Judged against the switch's live channels by presence id,
    # so a conversation on the desk phone counts as much as one in the
    # browser. No domain, or a switch that will not answer, means "not busy".
    busy_route = busy_action_route(forwarding, own_ext)
    if busy_route and domain and person_on_call(own_ext, domain, log=log):
        plan["reroute"], plan["rule"] = busy_route, "on another call (call waiting off)"
        return plan

    # 4. The call rings. Which devices, in what order, for how long, and what
    #    happens if nobody picks up. The device rows the screen saves are read
    #    by person_endpoints (the rules live in that module); a person who has
    #    touched nothing gets today's browser-plus-desk-phone bridge.
    plan["ring_seconds"], plan["person_seconds"] = person_ring_seconds(forwarding, own_ext, company_seconds)
    endpoints = person_endpoints(forwarding, own_ext, company_seconds)
    plan["endpoints"] = endpoints
    if endpoints["legs"]:
        plan["ring_seconds"] = endpoints["ring_seconds"]
    failure = _person_dict(incoming.get("failure_action"))
    route = person_route(failure, own_ext, allowed=PERSON_AFTER_RING_TYPES)
    if route and not (route["type"] == "EXTENSION" and route["value"] == own_ext):
        plan["after_ring"] = route
    elif not route:
        kind = str(failure.get("type") or "").strip().upper()
        if failure.get("enabled") and kind in PERSON_ROUTE_TYPES and kind not in PERSON_AFTER_RING_TYPES:
            plan["after_ring_skipped"] = kind
    if endpoints.get("all_off"):
        # Every device switched off is the person saying "do not ring me":
        # the caller goes where an unanswered call would have gone.
        plan["reroute"] = plan["after_ring"] or _own_voicemail(own_ext)
        plan["rule"] = "all devices switched off"
    return plan


# The platform's stock voicemail prompt: every tenant's media library seeds a
# "Default voicemail" row pointing at this file, and fetch_greeting() falls back
# to the shared default/recording/ copy when the company has no copy of its own.
STOCK_VOICEMAIL_GREETING = "mcm-default-vm-default.mp3"


def stock_voicemail_greeting_actions(company_uuid, extension):
    """The stock "not available, please leave a message" prompt, or [] when
    even that cannot be fetched (the beep alone is still better than silence)."""
    try:
        path = fetch_greeting(company_uuid, STOCK_VOICEMAIL_GREETING, log=log)
        if path:
            log("info", "stock voicemail greeting", extension=extension, file=STOCK_VOICEMAIL_GREETING)
            return [{"application": "playback", "data": path}]
        log("warn", "stock voicemail greeting could not be fetched, playing the beep only",
            extension=extension)
    except Exception as e:
        log("error", "stock voicemail greeting failed, playing the beep only: %s" % e,
            extension=extension)
    return []


def person_greeting_actions(company_uuid, extension):
    """The playback of the person's own voicemail greeting when they recorded
    one, otherwise the platform's stock prompt. Read as `greetings.voicemail`,
    `voicemail_greeting` or `vm`, whichever is present; fetched once from
    object storage by the same helper the queue greetings use and played from
    disk after that. Until 5 Sep 2026 a person with no greeting gave the
    caller a bare beep, which nobody recognised as voicemail.
    """
    try:
        # The person's own recording, else the company's (Company > Greetings >
        # Voicemail message), else the stock prompt. greeting_file_for holds
        # the rule, including a company row marked locked.
        name, source = greeting_file_for(company_db_name(company_uuid), company_uuid, extension, "voicemail")
        if not name:
            return stock_voicemail_greeting_actions(company_uuid, extension)
        path = fetch_greeting(company_uuid, name, log=log)
        if not path:
            log("warn", "personal voicemail greeting could not be fetched, using the stock one",
                extension=extension, file=name)
            return stock_voicemail_greeting_actions(company_uuid, extension)
        log("info", "person rule applied", rule="voicemail greeting", extension=extension, file=name, source=source)
        return [{"application": "playback", "data": path}]
    except Exception as e:
        log("error", "personal voicemail greeting failed, using the stock one: %s" % e,
            extension=extension)
        return stock_voicemail_greeting_actions(company_uuid, extension)


# MCM_C10_GROUP_MAILBOX: a department or contact centre deposits into its OWN
# mailbox, with its OWN greeting. Imported defensively -- a missing module
# leaves every call doing exactly what it does today.
try:
    from group_mailbox import resolve_group_mailbox as _c10_resolve_group_mailbox
except Exception:  # pragma: no cover - the un-deployed state
    _c10_resolve_group_mailbox = None


def group_office_greetings(company_uuid, site_uuid):
    """The OFFICE rung of the greeting ladder. {} when there is no office.

    AUDIT D-5: the only call site used to pass None here, so the rung existed
    and could never fire. The office's voicemail settings live in the
    `voicemail_pin` office section -- the same section C10's office retention
    and PIN rungs read -- so the greetings hang off it rather than needing a
    store of their own. `site_policy_sections` holds 0 rows platform-wide
    today, so this returns {} and the ladder answers exactly as it does now.
    """
    if not company_uuid or not site_uuid:
        return {}
    try:
        section = site_policy_section(company_uuid, site_uuid, "voicemail_pin") or {}
        if not isinstance(section, dict):
            return {}
        return _as_object(section.get("greetings"))
    except Exception as e:
        # A greeting is never worth failing a call over. Fall to the company.
        log("error", "office greeting lookup failed, falling to the company one: %s" % e,
            company=str(company_uuid), site=str(site_uuid))
        return {}


def group_mailbox_actions(db_name, company_uuid, group):
    """The deposit into a group's own mailbox, or [] to leave today's route.

    [] is never "hang up": the caller falls through to the group's failover and
    then to the number's own no-answer rule, exactly as before this existed.

    The greeting ladder is the group's own recording, then its OFFICE's, then
    the company default, then the stock prompt. A PERSON's greeting is never
    consulted -- there is no call to person_record here, and that absence is
    the whole point.
    """
    if _c10_resolve_group_mailbox is None or not group:
        return []
    try:
        greetings = company_greetings(db_name) if db_name else {}
        office = group_office_greetings(company_uuid, (group or {}).get("site_uuid"))
        decision = _c10_resolve_group_mailbox(group, office, greetings)
    except Exception as e:
        log("error", "group mailbox decision failed, using the old fallback: %s" % e)
        return []

    if not decision.get("use"):
        problem = decision.get("problem") or ""
        if problem and problem != "no mailbox on this group":
            log("warn", "group mailbox not used", reason=problem,
                group=str((group or {}).get("name") or ""))
        return []

    extension = decision["extension"]
    actions = [
        {"application": "set", "data": f"accountcode={company_uuid}"},
        {"application": "set", "data": f"vm_target_extension={extension}"},
        {"application": "answer", "data": ""},
    ]

    name = decision.get("greeting") or ""
    path = None
    if name:
        try:
            path = fetch_greeting(company_uuid, name, log=log)
        except Exception as e:
            log("error", "group greeting could not be fetched, using the stock one: %s" % e,
                extension=extension, file=name)
    if path:
        actions.append({"application": "playback", "data": path})
        log("info", "group rule applied", rule="voicemail greeting",
            extension=extension, file=name, source=decision.get("source"))
    else:
        actions += stock_voicemail_greeting_actions(company_uuid, extension)

    return actions + voicemail_limit_actions(company_uuid) + [
        {"application": "lua", "data": FS_SCRIPTS + "save-voicemail.lua"},
    ]


def person_external_leg(company_uuid):
    """A renderer for the outside-number leg of a person's ring plan, or None
    when the company cannot place outside calls right now.

    The leg is a carrier call, so it carries everything the outbound branch
    puts on a carrier call - the provider's prefixes, the billing headers,
    G.711 codecs, the route through the proxy - as per-leg options, because it
    rings inside the same bridge as the browser and the desk phone.

    Two things are deliberate. The caller ID is one of the company's own
    numbers: a carrier rejects a forwarded call that presents the original
    caller's number, and a rejected forward is a lost call. And the leg is
    only connected after the person presses 1: a mobile network's own
    voicemail answers within seconds, and without the confirmation it would
    take every call the person did not pick up before the browser or desk
    phone could."""
    provider = get_outbound_provider()
    if not provider:
        return None
    caller = re.sub(r"^\+", "", str(get_caller_did(company_uuid) or ""))
    if not caller:
        return None

    def render(number, seconds):
        formatted = format_outbound_number(number, provider)
        opts = ",".join([
            "leg_timeout=%d" % int(seconds),
            "group_confirm_key=1",
            "group_confirm_file=%sivr-to_accept_press_one.wav" % CALLIE_IVR,
            "origination_caller_id_number=%s" % caller,
            "origination_caller_id_name=%s" % caller,
            "sip_from_uri=sip:%s@%s" % (caller, SERVER_IP),
            "sip_route_uri=sip:127.0.0.1:5060",
            "absolute_codec_string=^^:PCMA:PCMU",
            "rtcp_mux=false",
            "sip_h_X-Outbound=Y",
            "sip_h_X-Billable=Y",
            "sip_h_X-Billing-Owner-UUID=%s" % company_uuid,
            "sip_h_X-Outbound-Row-Owner=%s" % company_uuid,
            "sip_h_X-ForwardType=PERSON_DEVICE",
            "provider_uuid=%s" % provider["uuid"],
        ])
        return "[%s]sofia/external-carrier/%s@%s" % (opts, formatted, provider["host_ip_outbound"])

    return render


def person_after_ring_actions(route, own_ext, domain, company_uuid):
    """What runs after the bridge to the person has failed - busy, no answer,
    not registered - for a route person_call_plan allowed there."""
    if not route:
        return []
    kind, value = route["type"], route["value"]
    if kind == "VOICEMAIL":
        return [
            {"application": "set", "data": f"accountcode={company_uuid}"},
            {"application": "set", "data": f"vm_target_extension={value}"},
            {"application": "answer", "data": ""},
        ] + person_greeting_actions(company_uuid, value) + voicemail_limit_actions(company_uuid) + [
            {"application": "lua", "data": FS_SCRIPTS + "save-voicemail.lua"},
        ]
    if kind == "EXTENSION":
        return [{"application": "bridge", "data": person_bridge_legs(company_uuid, value, domain)}]
    if kind == "PHONE":
        # The outside number the person chose as their missed-call destination.
        # Reuses the simultaneous-ring outside-number renderer, so this leg
        # carries the same caller ID, billing headers, codecs and press-1
        # confirmation. No provider (or no company caller ID) means no leg, and
        # the caller falls through to their voicemail as before.
        #
        # This is an unattended carrier call the company pays for, so it gets
        # the same refusals the direct outbound path applies: high-risk ranges,
        # then the company's international rule (company ceiling; no person
        # override on an automatic forward). Refused = skipped, never bridged;
        # any error judging the rules also refuses (fail-closed).
        try:
            rules = get_calling_rules(domain_to_dbname(domain), company_uuid, None)
            refusal = (high_risk_refusal(value, rules.get("allowed_global_ranges"))
                       or international_refusal(value, get_caller_did(company_uuid) or "", rules))
        except Exception as e:
            refusal = "calling rules could not be judged: %s" % e
        if refusal:
            log("warn", "after-ring outside number refused", extension=own_ext, dst=value, reason=refusal)
            return []
        render = person_external_leg(company_uuid)
        dialstring = render(value, RING_SECONDS_MAX) if render else None
        if dialstring:
            return [{"application": "bridge", "data": dialstring}]
        return []
    if kind in ("QUEUE", "IVR"):
        # Route the caller into the queue or menu exactly the way a menu key
        # press does: transfer into that route type's context, which the
        # dispatcher hands to build_transfer_dialplan. company_uuid and the
        # billing owner travel as channel variables, so the target routes with
        # the right tenant. An unknown route type leaves the call as today.
        ctx = CONTEXT_FOR_ROUTE.get(kind)
        if ctx:
            return [{"application": "transfer", "data": "%s XML %s" % (value, ctx)}]
        return []
    if kind == "HANGUP":
        return [{"application": "hangup", "data": "NORMAL_CLEARING"}]
    return []


_department_cache = {}
_department_cache_time = {}


def _c10_group_site_uuid(raw):
    """A department's office uuid out of `ring_groups.site`, or "".

    MCM_C10_GROUP_MAILBOX. That column is TEXT and holds
    {"label": "<office name>", "value": "<sites.uuid>"} on every tenant that has
    a department (29 of 29 rows sampled on 181, 21 Sep 2026). A bare uuid string
    is accepted too. Anything else means no office was stated, and "" is the
    honest answer rather than a guess.
    """
    if raw in (None, ""):
        return ""
    if isinstance(raw, str):
        stripped = raw.strip()
        if not stripped:
            return ""
        if stripped[0] not in "{[":
            return stripped
    node = _as_object(raw)
    return str(node.get("value") or node.get("uuid") or node.get("site_uuid") or "").strip()


def department_record(db_name, group_uuid):
    """A Group (ring group): who is in it, how long to ring them, and where a
    caller goes when nobody picks up.

    Read from `<db>.ring_groups`, the table the API writes the Groups screen to.
    `members` is a JSON array whose `value` on each entry is the member's
    EXTENSION - not their uuid - which is what a bridge needs.

    Returns None when the group cannot be read or has been emptied, and the
    caller then routes the call the way it routes any number it cannot place.
    Inventing a member would ring a stranger; guessing an extension would ring
    nobody and look like a fault on the phone rather than in the setting.
    """
    if not db_name or not group_uuid:
        return None

    key = "%s:%s" % (db_name, group_uuid)
    now = time.time()
    if key in _department_cache and (now - _department_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _department_cache[key]

    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute(
                # MCM_C10_GROUP_MAILBOX: `site` as well, so a department has an
                # office identity and the office rung of the greeting ladder
                # has something to resolve against.
                "SELECT name, extension, members, site, forward_call_actions "
                "FROM `%s`.ring_groups WHERE uuid = %%s LIMIT 1" % db_name,
                (group_uuid,),
            )
            row = cur.fetchone()
    except Exception as e:
        log("error", "group lookup failed: %s" % e)
        return None

    if not row:
        log("warn", "group not found", group=group_uuid, db=db_name)
        return None

    raw_members = row.get("members")
    if isinstance(raw_members, str):
        try:
            raw_members = json.loads(raw_members)
        except Exception:
            raw_members = []
    if not isinstance(raw_members, list):
        raw_members = []

    extensions = []
    for member in raw_members:
        if not isinstance(member, dict):
            continue
        # A member removed from the group is kept in the JSON with this flag on
        # some tenants rather than being deleted from the array.
        if member.get("is_deleted"):
            continue
        ext = str(member.get("value") or member.get("extension") or "").strip()
        if ext and ext not in extensions:
            extensions.append(ext)

    settings = _as_object(row.get("forward_call_actions"))
    handling = _as_object(settings.get("call_handling"))

    try:
        timeout = int(handling.get("timeout") or 0)
    except Exception:
        timeout = 0

    failover = _as_object(handling.get("failover"))
    failover_type = str(failover.get("type") or "").strip().upper()
    failover_value = str(failover.get("value") or "").strip()

    record = {
        "name": str(row.get("name") or ""),
        "extension": str(row.get("extension") or ""),
        # MCM_C10_GROUP_MAILBOX: the department's own office, normalised out of the
        # {"label","value"} the Departments screen stores. "" means this
        # department states no office, and the office rung simply does not fire.
        "site_uuid": _c10_group_site_uuid(row.get("site")),
        "extensions": extensions,
        "timeout": timeout,
        # Only the destinations person_after_ring_actions can actually build.
        # Anything else is dropped here rather than emitted as a dead action.
        "failover": ({"type": failover_type, "value": failover_value}
                     if failover_type in ("VOICEMAIL", "EXTENSION", "HANGUP") and
                     (failover_value or failover_type == "HANGUP") else None),
        "strategy": str(settings.get("ring_strategy") or "ring_all").strip().lower(),
        # "Call waiting for members": off leaves a member already on a call
        # out of the ring. Anything but an explicit off is on (today's way).
        "call_waiting": handling.get("call_waiting") not in (False, 0, "false", "FALSE", "0", "NO", "no", "off"),
        # MCM_C14_SWITCH_POLICY_PARITY: the group's OWN mailbox block. Without this key
        # C10's group_mailbox_enabled() is False for every department that has
        # ever existed, because the record it is handed has never carried one.
        # Two homes are read because `forward_call_actions` is where this table
        # keeps call_handling and ring_strategy both; neither home is populated
        # on any tenant today, so an empty dict here is exactly today's route.
        "voicemail": (_as_object(settings.get("voicemail"))
                      or _as_object(handling.get("voicemail"))),
    }

    _department_cache[key] = record
    _department_cache_time[key] = now
    return record


# suppress_cng on every leg that rings a person (browser phone or desk phone):
# FreeSWITCH otherwise offers comfort-noise payload 13 to the browser, Chrome
# then sends only CN packets while the agent is silent or muted, and the media
# timer (which ignores CN) cuts the call. 11 of 33 dropped calls on 4-5 Sep 2026.
# MCM_RING_ROTATION: round robin has to remember something, or it is not round robin.
#
# One counter per group, kept in this process. Losing it to a restart costs one
# call's worth of fairness; writing it to a database would cost every ringing
# caller a write on the setup path, which is a far worse trade. The lock is
# needed because lookups are answered from a fixed thread pool (see main()).
_ROTATION_LOCK = threading.Lock()
_rotation_counter = {}


def _rotation_start(group_key, size):
    """Which member starts this call's ring, for a group that rotates.

    Returns 0 - today's behaviour, the first member - whenever there is nothing
    to rotate (one member) or nothing to rotate against (no group id). A roster
    that has shrunk since the last call is handled by the modulo, so removing
    people can never index past the end of the list.
    """
    if size <= 1 or not group_key:
        return 0
    with _ROTATION_LOCK:
        current = _rotation_counter.get(group_key, 0)
        _rotation_counter[group_key] = (current + 1) % size
    return current % size


def department_bridge_target(extensions, domain, strategy, company_uuid=None, group_key=None):
    """The bridge string that rings a group's members.

    Each member is reached on both their browser phone and their desk phone at
    once, which is what a single extension already does. How the MEMBERS are
    ordered against each other is the group's ring strategy:

      ring_all / simultaneous   joined with "," - everybody rings together
      round_robin               joined with "|", starting one member further
                                along than the last call, so the work goes
                                round the team instead of always landing on
                                whoever happens to be first in the list
      random                    joined with "|", shuffled for this call
      linear                    joined with "|", in the order the group was
                                saved - which is what linear means
      longest_idle              joined with "|", in the saved order. NOT the
                                behaviour the screen describes: nothing on this
                                path knows who has been idle longest. The agent
                                picker on :9006 does, for queues, and teaching
                                ring groups to ask it is CC-8b. The option is
                                labelled on screen as not in effect until then.

    Anything unrecognised rings in the saved order, exactly as before.
    """
    if not extensions:
        return ""
    order = list(extensions)
    simultaneous = strategy in ("", "ring_all", "simultaneous")
    if not simultaneous and len(order) > 1:
        if strategy == "round_robin":
            start = _rotation_start(group_key, len(order))
            order = order[start:] + order[:start]
        elif strategy == "random":
            random.shuffle(order)
    # C12: a member may be a room handset rather than a person. A person's
    # legs are byte-identical to the line this replaces; a room gets its
    # handset legs with no browser leg nobody could answer, and a member
    # that is neither is dropped rather than joined as an empty leg.
    per_member = c12_room_members.group_member_targets(
        get_db, log, person_bridge_legs, desk_legs, company_uuid, order, domain)
    separator = "," if simultaneous else "|"
    return separator.join(per_member)


def transfer_fallback_actions(company_uuid, domain, target_ext, ring_seconds):
    """Where a transferred caller goes when the person they were passed to
    does not answer, is busy, or is not signed in.

    The leg being routed on a transfer is the OUTSIDE caller. Ending the
    dialplan at the bridge hangs up on them - the ordinary case being a
    colleague who is not registered - so they fall through to the same place a
    direct inbound call to that person would land: the person's own after-ring
    rule, and their voicemail when they have saved no usable one - a "hang up"
    rule included, because a transfer must always land somewhere.

    Returns [] and logs rather than raising: a fallback that cannot be built
    leaves the call behaving exactly as it does today.
    """
    try:
        plan = person_call_plan(person_record(company_uuid, target_ext),
                               target_ext, ring_seconds)
        route = plan.get("after_ring")
        if not route or route["type"] == "HANGUP":
            # A person may set "hang up" for calls that ring them directly, and
            # that is their business. It is not a licence to drop somebody a
            # colleague has just handed over mid-conversation, which is the
            # complaint this whole change exists to answer. Voicemail can be
            # listened to; a dropped call cannot. So on the transfer path the
            # fallback always lands somewhere, never nowhere.
            route = _own_voicemail(target_ext)
        actions = person_after_ring_actions(route, target_ext, domain, company_uuid)
        if actions:
            log("info", "transfer fallback", extension=target_ext,
                to=route.get("type"), value=route.get("value"))
        else:
            log("warn", "no transfer fallback for this person, the caller is dropped "
                        "if they do not answer", extension=target_ext)
        return actions
    except Exception as e:
        log("error", "transfer fallback could not be built, leaving the call as today: %s" % e,
            extension=target_ext)
        return []


_recording_cache = {}
_recording_cache_time = {}


VM_EMAIL_SHAPE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")

_vm_notify_cache = {}
_vm_notify_cache_time = {}


def company_voicemail_notify(db_name):
    """The company's voicemail-email settings, or {} when there are none.

    Same reserved record as the opening hours and the ring time. Any failure
    returns nothing, which reads as "not switched on" - the safe direction for
    this one, because the cost of a missed notification is an inconvenience and
    the cost of mailing a voicemail to the wrong inbox is not.
    """
    if not db_name:
        return {}
    now = time.time()
    if db_name in _vm_notify_cache and (now - _vm_notify_cache_time.get(db_name, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _vm_notify_cache[db_name]

    notify = {}
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute(
                "SELECT settings FROM `%s`.user_template WHERE name = %%s LIMIT 1" % db_name,
                (COMPANY_DEFAULT_TEMPLATE,),
            )
            row = cur.fetchone() or {}
            notify = _as_object(_as_object(row.get("settings")).get("voicemail_notify"))
    except Exception as e:
        log("error", "voicemail notify lookup failed, treating as off: %s" % e)
        return {}

    _vm_notify_cache[db_name] = notify
    _vm_notify_cache_time[db_name] = now
    return notify


def user_email(db_name, extension):
    """The mailbox owner's own email address, or "" if they have none."""
    if not db_name or not extension:
        return ""
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT u.email
                FROM users u
                JOIN companies c ON c.uuid = u.company_uuid
                WHERE c.db_name = %s AND u.extension = %s AND u.status = 'ACTIVE'
                LIMIT 1
            """, (db_name, extension))
            row = cur.fetchone() or {}
    except Exception as e:
        log("error", "mailbox owner lookup failed, no voicemail email sent: %s" % e)
        return ""
    return str(row.get("email") or "").strip()


def voicemail_notify_actions(db_name, target_ext):
    """The channel variables that tell the recording script where to mail this
    message, or [] when it should not mail anything.

    Everything uncertain returns [] and no mail is sent. A voicemail that
    silently reaches the wrong inbox cannot be taken back, so this is the one
    place in the file where doing nothing is the safe answer rather than the
    conservative one.
    """
    notify = company_voicemail_notify(db_name)
    if not notify or notify.get("enabled") is not True:
        return []

    send_to = str(notify.get("send_to") or "person").strip().lower()
    if send_to == "address":
        address = str(notify.get("address") or "").strip()
        if not address:
            log("info", "voicemail email is on but no address is stored", extension=target_ext)
            return []
    else:
        # `person` is the default for anything unrecognised: a target we do not
        # know must not fall through to a fixed address nobody can see.
        address = user_email(db_name, target_ext)
        if not address:
            log("info", "voicemail email is on but the mailbox owner has no address",
                extension=target_ext)
            return []

    # A last shape check, deliberately the SAME pattern the portal validates
    # with (`EMAIL_SHAPE` in company-voicemail.tsx). Two different opinions about
    # what an address looks like is how a value saves on one side and is refused
    # on the other. Not a full RFC 5322 check - no regex does that correctly -
    # but it catches what people actually mistype, and an earlier "@" in address
    # test let a bare "@" through.
    if not VM_EMAIL_SHAPE.match(address):
        log("warn", "voicemail email address does not look like one, not sending",
            extension=target_ext)
        return []

    return [
        {"application": "set", "data": "vm_notify_email=%s" % address},
        {"application": "set", "data": "vm_notify_attach=%s"
            % ("true" if notify.get("attach_audio") is True else "false")},
    ]


def company_recording_policy(db_name):
    """Whether this company records calls, and which direction.

    Returns one of "off", "all", "incoming", "outgoing".

    Anything missing, unreadable, or a shape this was not written for returns
    "off". That is the safe direction here and it is the opposite of the
    opening-hours rule: recording a call that should not have been recorded is a
    legal problem in most of the countries this platform sells into, while
    failing to record one is an inconvenience. So uncertainty means do not.
    """
    if not db_name:
        return "off"

    now = time.time()
    if db_name in _recording_cache and (now - _recording_cache_time.get(db_name, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _recording_cache[db_name]

    # Recording is on unless a company has explicitly turned it off.
    mode = DEFAULT_RECORDING_MODE
    try:
        automatic = _as_object(_as_object(company_section(db_name, "recording")).get("automatic"))
        if "enabled" in automatic:
            if automatic.get("enabled") is True:
                value = str(automatic.get("value") or "").strip().lower()
                mode = value if value in ("all", "incoming", "outgoing") else DEFAULT_RECORDING_MODE
            else:
                mode = "off"
    except Exception as e:
        log("error", "recording policy lookup failed, not recording: %s" % e)
        return "off"

    _recording_cache[db_name] = mode
    _recording_cache_time[db_name] = now
    return mode


_effective_recording_cache = {}
_effective_recording_time = {}


def _recording_mode(node):
    automatic = _as_object(_as_object(node).get("automatic"))
    if automatic.get("enabled") is not True:
        return "off"
    value = str(automatic.get("value") or "").strip().lower()
    return value if value in ("all", "incoming", "outgoing") else DEFAULT_RECORDING_MODE


def effective_recording_policy(db_name, company_uuid, site_uuid=None,
                               user_uuid=None, extension=None):
    """Recording after company -> office -> user resolution.

    Failure is always off: recording without a valid instruction is a legal
    risk, whereas missing one recording is operationally recoverable.
    """
    key = (str(db_name), str(company_uuid), str(site_uuid),
           str(user_uuid or ""), str(extension or ""))
    now = time.time()
    if key in _effective_recording_cache and (now - _effective_recording_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _effective_recording_cache[key]
    try:
        user = user_policy_record(company_uuid, user_uuid=user_uuid, extension=extension)
        resolved_site = site_uuid or (user.get("site_uuid") if user else None)
        # MCM_POLICY_PERSON_FALLBACK (20 Sep 2026)
        # Read the person FIRST. The office layer has never been adopted by any
        # tenant - site_policy_sections has 0 rows across all 82 - so the gate
        # below used to fire on every call and threw the person away unread.
        #
        # The gate still exists, and still preserves today's exact company-only
        # answer, but only when there is genuinely nothing underneath the
        # company to resolve. That condition matters: a company node with no
        # apply/locked/override boolean resolves as apply=False, so handing an
        # absent person node to the resolver would return None and record
        # nothing for a company that has recording switched on.
        #
        # When the person HAS saved a preference, resolve_policy_node() decides,
        # and it already honours a company lock - an applied-and-locked company
        # rule still overrides the person, which is what the admin screen
        # promises.
        user_node = _as_object(user.get("settings")).get("recording") if user else None
        if user_node is None and site_policy_section(company_uuid, resolved_site, "recording") is None:
            mode = company_recording_policy(db_name)
            _effective_recording_cache[key] = mode
            _effective_recording_time[key] = now
            return mode
        node, source, locked_by = effective_policy_node(
            db_name, company_uuid, resolved_site, "recording", user_node)
        mode = _recording_mode(node) if node is not None else "off"
        log("info", "recording policy resolved", company=company_uuid,
            site=resolved_site, user=(user or {}).get("uuid"), source=source,
            locked_by=locked_by, mode=mode)
    except Exception as e:
        log("error", "effective recording policy failed, not recording: %s" % e,
            company=company_uuid, site=site_uuid)
        return "off"
    _effective_recording_cache[key] = mode
    _effective_recording_time[key] = now
    return mode


_campaign_recording_cache = {}
_campaign_recording_cache_time = {}


def campaign_recording_policy(campaign_uuid):
    """What THIS campaign says about recording its own calls.

    Returns "off", "all", "incoming" or "outgoing", read from the campaign's
    own settings.recording.automatic block - the Call Recording switch on
    Campaign > Hours & recording.

    A campaign is an explicit, time-boxed instruction from the company's own
    administrator, so a campaign that switches recording on records even when
    the company-wide default is off. A campaign that leaves it off says
    nothing and the company default decides, exactly as before this existed.

    The switch stores value "all"; an older or unexpected value on an
    outbound campaign is read as "all" rather than silently dropping the
    instruction, because a campaign the administrator switched on is meant to
    be recorded. Anything missing or unreadable returns "off" - the same safe
    direction company_recording_policy() takes, and the company rule still
    gets its say afterwards.
    """
    key = str(campaign_uuid or "").strip()
    if not key or len(key) != 24:
        return "off"

    now = time.time()
    if key in _campaign_recording_cache and (now - _campaign_recording_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _campaign_recording_cache[key]

    mode = "off"
    try:
        from queue_media import _queues_collection
        from bson import ObjectId

        collection = _queues_collection()
        if collection is not None:
            doc = collection.database["campaigns"].find_one(
                {"_id": ObjectId(key)}, {"settings.recording.automatic": 1}) or {}
            automatic = _as_object(_as_object(_as_object(doc.get("settings")).get("recording")).get("automatic"))
            if automatic.get("enabled") is True:
                value = str(automatic.get("value") or "").strip().lower()
                mode = value if value in ("all", "incoming", "outgoing") else "all"
    except Exception as e:
        # Never fatal: a campaign rule that cannot be read leaves the company
        # rule in charge, which is what happened before this function existed.
        log("warn", "campaign recording rule not read, using the company rule: %s" % str(e)[:120],
            campaign=key)
        mode = "off"

    _campaign_recording_cache[key] = mode
    _campaign_recording_cache_time[key] = now
    return mode


_coaching_cache = {}
_coaching_cache_time = {}


def coaching_recording_mode(db_name, extension):
    """What this person's coaching team says about recording their own calls:
    "off" (no team, team says off, table missing, anything unreadable),
    "all", "inbound" or "outbound". The strongest rule across their teams wins
    (all > a direction). Never raises."""
    ext = str(extension or "").strip()
    if not db_name or not ext:
        return "off"
    key = "%s:%s" % (db_name, ext)
    now = time.time()
    if key in _coaching_cache and (now - _coaching_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _coaching_cache[key]
    mode = "off"
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT record_calls, trainees FROM `%s`.coaching_teams "
                        "WHERE record_calls <> 'off'" % db_name)
            rows = cur.fetchall() or []
        found = set()
        for row in rows:
            trainees = row.get("trainees")
            if isinstance(trainees, str):
                try:
                    trainees = json.loads(trainees)
                except Exception:
                    trainees = []
            if not isinstance(trainees, list):
                continue
            if any(isinstance(t, dict) and str(t.get("extension") or "").strip() == ext for t in trainees):
                found.add(str(row.get("record_calls") or "off").strip().lower())
        if "all" in found or ("inbound" in found and "outbound" in found):
            mode = "all"
        elif "inbound" in found:
            mode = "inbound"
        elif "outbound" in found:
            mode = "outbound"
    except Exception as e:
        # No table yet (tenant never made a team) is the common case; log at
        # debug so a healthy switch does not fill its log with it.
        log("debug", "coaching recording rule not read, using the company policy: %s" % str(e)[:120],
            db=db_name, extension=ext)
        mode = "off"
    _coaching_cache[key] = mode
    _coaching_cache_time[key] = now
    return mode


def should_record(mode, direction):
    """direction is "inbound" or "outbound"."""
    if mode == "all":
        return True
    if mode == "incoming":
        return direction == "inbound"
    if mode == "outgoing":
        return direction == "outbound"
    return False


def company_on_demand_enabled(db_name):
    """Whether on-demand (agent-triggered) recording is enabled for the company."""
    if not db_name:
        return False
    try:
        on_demand = _as_object(_as_object(company_section(db_name, "recording")).get("on_demand"))
        return on_demand.get("enabled") is True
    except Exception as e:
        log("error", "on-demand policy lookup failed: %s" % e)
        return False


def ondemand_actions(company_uuid, dtmf_leg="peer"):
    """Softphone Recording button sends *2 (start) / *3 (stop) as DTMF."""
    return [
        {"application": "set", "data": "recording_follow_transfer=true"},
        {"application": "set",
         "data": "api_hangup_hook=lua %supload_recording.lua ${uuid} %s" % (FS_SCRIPTS, company_uuid)},
        {"application": "bind_digit_action",
         "data": "ondrec,*2,exec:lua,%sondemand_record.lua start,%s,self" % (FS_SCRIPTS, dtmf_leg)},
        {"application": "bind_digit_action",
         "data": "ondrec,*3,exec:lua,%sondemand_record.lua stop,%s,self" % (FS_SCRIPTS, dtmf_leg)},
        {"application": "digit_action_set_realm", "data": "ondrec"},
    ]


# ---------------------------------------------------------------------------
# Company greetings, the voicemail length and the recording notice (9 Sep 2026).
#
# Company > Greetings stored four recordings that no call ever played, and each
# person's Greetings tab stored the same four of which only voicemail was read.
# They are resolved here, person first, company second, and handed to the
# dialplan as ordinary sets and playbacks. Company > Policies stored a maximum
# message length and a recording-notice switch that nothing read; both are
# sent down the channel from here.
# ---------------------------------------------------------------------------
_company_db_cache = {}
_company_db_cache_time = {}


def company_db_name(company_uuid):
    """The tenant database of a company, or None. The inverse of company_uuid_for_db."""
    uuid = str(company_uuid or "").strip()
    if not uuid:
        return None
    now = time.time()
    if uuid in _company_db_cache and (now - _company_db_cache_time.get(uuid, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _company_db_cache[uuid]
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT db_name FROM companies WHERE uuid = %s LIMIT 1", (uuid,))
            row = cur.fetchone() or {}
            name = str(row.get("db_name") or "").strip() or None
    except Exception as e:
        log("error", "database lookup by company failed: %s" % e, company=uuid)
        return None
    _company_db_cache[uuid] = name
    _company_db_cache_time[uuid] = now
    return name


_company_greetings_cache = {}
_company_greetings_cache_time = {}


def company_greetings(db_name):
    """The company's Greetings section as a dict, or {}. Cached briefly like
    the other company rules; a failure reads as "none set"."""
    if not db_name:
        return {}
    now = time.time()
    if db_name in _company_greetings_cache and (now - _company_greetings_cache_time.get(db_name, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _company_greetings_cache[db_name]
    try:
        value = _person_dict(company_section(db_name, "greetings"))
    except Exception as e:
        log("error", "company greetings lookup failed, treating as none: %s" % e, db=db_name)
        value = {}
    _company_greetings_cache[db_name] = value
    _company_greetings_cache_time[db_name] = now
    return value


# The person's Greetings tab stored the voicemail choice under three names
# over time; the other three slots only ever had one.
GREETING_SLOT_KEYS = {
    "voicemail": ("voicemail", "voicemail_greeting", "vm"),
}


def _greeting_block_file(block):
    """The recording named by a switched-on greeting block, or None. The
    website has stored the choice two ways: `value` as the filename, or
    `value` as {label, value}. A block that is off, or names nothing usable,
    is None - a half-finished setting is not an instruction to play silence."""
    block = _person_dict(block)
    if not block.get("enabled"):
        return None
    value = block.get("value")
    if isinstance(value, dict):
        value = value.get("value")
    return safe_name(value)


def _first_greeting_block(blocks, slot):
    for key in GREETING_SLOT_KEYS.get(slot, (slot,)):
        candidate = _person_dict(blocks.get(key))
        if candidate:
            return candidate
    return {}


def greeting_file_for(db_name, company_uuid, extension, slot):
    """Which recording plays for this slot: (filename, "person" | "company"),
    or (None, None). The person's own choice wins unless the company has
    locked the slot; the company's applies where the person has none."""
    company_block = _first_greeting_block(company_greetings(db_name), slot) if db_name else {}
    locked = company_block.get("locked") is True
    if extension and not locked:
        try:
            record = person_record(company_uuid, extension)
        except Exception:
            record = None
        greetings = _person_dict(record.get("greetings")) if isinstance(record, dict) else {}
        person_file = _greeting_block_file(_first_greeting_block(greetings, slot))
        if person_file:
            return person_file, "person"
    company_file = _greeting_block_file(company_block)
    if company_file:
        return company_file, "company"
    return None, None


def welcome_greeting_disabled(did_media):
    """True only when the number's own Media settings switch the welcome off.

    The flag is did_numbers.forward_call_actions.media.welcome.enabled. It
    matters for more than audio: the welcome slot is the only thing in
    call_audio_actions that carries an `answer`, so honouring this flag is what
    stops the caller being answered - and billed - before anybody is rung.

    Strict on purpose. Absent, malformed or unreadable all mean "not disabled",
    so a number that has never had the setting saved behaves as it does today.
    """
    if not isinstance(did_media, dict):
        return False
    block = did_media.get("welcome")
    if not isinstance(block, dict) or "enabled" not in block:
        return False
    flag = block.get("enabled")
    if isinstance(flag, bool):
        return not flag
    if isinstance(flag, (int, float)):
        return flag == 0
    if isinstance(flag, str):
        return flag.strip().lower() in ("false", "0", "n", "no", "off", "")
    return False


def call_audio_actions(db_name, company_uuid, extension, did_media=None):
    """Welcome message, ringback and hold music for a call about to ring a
    person (extension) or a group (extension None: company greetings only).
    The sets come first and the welcome last, so the recording is answered
    and played once everything the bridge needs is on the channel. Each slot
    fails on its own: a recording that cannot be fetched is logged and skipped,
    never silence in place of ringing.

    did_media is the number's own forward_call_actions.media block. When it
    switches the welcome greeting off, the welcome slot is skipped - and with it
    the `answer` the welcome carries, so the caller is no longer answered before
    anybody has been rung. ring_tone and on_hold_music are unaffected."""
    sets, welcome = [], []
    suppress_welcome = welcome_greeting_disabled(did_media)
    for slot in ("ring_tone", "on_hold_music", "welcome_greeting"):
        if slot == "welcome_greeting" and suppress_welcome:
            log("info", "welcome greeting is off on this number, so the caller "
                        "is not answered before ringing", extension=extension)
            continue
        try:
            name, source = greeting_file_for(db_name, company_uuid, extension, slot)
            if not name:
                continue
            path = fetch_greeting(company_uuid, name, log=log)
            if not path:
                log("warn", "greeting could not be fetched, skipped", slot=slot, source=source,
                    extension=extension, file=name)
                continue
            if slot == "ring_tone":
                # transfer_ringback is what plays once the caller has been
                # answered (a welcome message does that); ringback before.
                sets += [
                    {"application": "set", "data": "ringback=%s" % path},
                    {"application": "set", "data": "transfer_ringback=%s" % path},
                    {"application": "set", "data": "instant_ringback=true"},
                ]
            elif slot == "on_hold_music":
                sets.append({"application": "set", "data": "hold_music=%s" % path})
            else:
                welcome = [
                    {"application": "answer", "data": ""},
                    {"application": "playback", "data": path},
                ]
            log("info", "greeting applied", slot=slot, source=source, extension=extension, file=name)
        except Exception as e:
            log("error", "greeting failed, skipped: %s" % e, slot=slot, extension=extension)
    return sets + welcome


VM_MAX_MINUTES_MIN = 1
VM_MAX_MINUTES_MAX = 15


def company_voicemail_max_seconds(company_uuid):
    """Company > Policies > maximum message length, in seconds, or None when
    the company has not set one (the script keeps its own default)."""
    try:
        db_name = company_db_name(company_uuid)
        if not db_name:
            return None
        policies = _person_dict(company_section(db_name, "company_policies"))
        minutes = _person_dict(policies.get("voicemail")).get("max_message_minutes")
        if minutes is None or minutes == "":
            return None
        minutes = int(float(minutes))
    except Exception as e:
        log("error", "voicemail length lookup failed, using the script default: %s" % e, company=company_uuid)
        return None
    minutes = max(VM_MAX_MINUTES_MIN, min(VM_MAX_MINUTES_MAX, minutes))
    return minutes * 60


def voicemail_limit_actions(company_uuid):
    """The channel variable save-voicemail.lua reads for its recording limit."""
    seconds = company_voicemail_max_seconds(company_uuid)
    if not seconds:
        return []
    return [{"application": "set", "data": "vm_max_seconds=%d" % seconds}]


def company_recording_notice(company_uuid):
    """(play the notice?, the company's own notice file or None).

    On unless the company switched it off under Company > Policies; unreadable
    means on - the notice is the caller's legal protection and the safe
    failure is to keep it. The file name is only trusted if safe_name() will
    have it (plain name, one extension, no path)."""
    try:
        db_name = company_db_name(company_uuid)
        if not db_name:
            return True, None
        recording = _person_dict(_person_dict(company_section(db_name, "company_policies")).get("call_recording"))
        enabled = recording.get("announcement_to_caller") is not False
        custom = safe_name(recording.get("announcement_file"))
        return enabled, (custom or None)
    except Exception as e:
        log("error", "recording notice lookup failed, playing it: %s" % e, company=company_uuid)
        return True, None


def company_recording_notice_scope(company_uuid):
    """'all' or 'two_party_only' from Company > Policies; unreadable means 'all'."""
    try:
        db_name = company_db_name(company_uuid)
        if not db_name:
            return "all"
        recording = _person_dict(_person_dict(company_section(db_name, "company_policies")).get("call_recording"))
        return notice_scope(recording)
    except Exception as e:
        log("error", "recording notice scope lookup failed, playing it: %s" % e, company=company_uuid)
        return "all"


def company_recording_notice_actions(company_uuid, direction, stock_notice, caller_number=None):
    """The notice actions for recording_actions(): nothing when the company
    turned the notice off, the company's own wording when it recorded one and
    it can be fetched, otherwise the stock file exactly as before."""
    enabled, custom = company_recording_notice(company_uuid)
    if not enabled:
        log("info", "recording notice off by company policy", company=company_uuid)
        return []
    # Two-party-consent rule (Company > Policies > Call recording notice >
    # "Play the notice for"). Inbound only; a caller we cannot place hears it.
    play, why = should_play_notice(company_recording_notice_scope(company_uuid), direction, caller_number)
    if not play:
        log("info", "recording notice skipped: %s" % why, company=company_uuid)
        return []
    if custom:
        try:
            path = fetch_greeting(company_uuid, custom, log=log)
        except Exception as e:
            log("warn", "company recording notice could not be fetched, playing the stock one: %s" % e,
                company=company_uuid, file=custom)
            path = None
        if path:
            log("info", "company recording notice", company=company_uuid, file=custom)
            if direction == "outbound":
                # MCM_RECORDING_NOTICE_ASYNC: see the stock notice below for why
                # "nolocal:" and why "::". Both are required.
                return [{"application": "export", "data": "nolocal:execute_on_answer=playback::%s" % path}]
            return [{"application": "pre_answer", "data": ""},
                    {"application": "playback", "data": path}]
        log("warn", "company recording notice unavailable, playing the stock one",
            company=company_uuid, file=custom)
    return stock_notice


def recording_actions(company_uuid, direction="inbound", caller_number=None):
    """Start the recorder, play the recording notice, and upload on hangup."""
    if direction == "outbound":
        notice = [
            # MCM_RECORDING_NOTICE_ASYNC - two changes, both load-bearing:
            #   nolocal:  the notice must fire on the CARRIER leg only. Plain
            #             "export" also sets the variable on the agent's own leg,
            #             so the agent heard the notice too AND their leg stuck in
            #             the same playback. 10 agent legs were found wedged this
            #             way. "nolocal:" keeps the prefixed name locally (which
            #             never matches the answer hook) and exports the clean one.
            #   ::        makes the switch QUEUE the playback as a private event
            #             instead of running it inline in the answer hook, where
            #             its blocking seconds raced the bridge hand-off.
            # See the patch docstring for the source that establishes both.
            {"application": "export",
             "data": "nolocal:execute_on_answer=playback::/etc/freeswitch/sounds/mcm/recording-announcement.wav"},
        ]
    else:
        notice = [
            {"application": "pre_answer", "data": ""},
            {"application": "playback", "data": "/etc/freeswitch/sounds/mcm/recording-announcement.wav"},
        ]
    return [
        {"application": "set", "data": "recording_follow_transfer=true"},
        {"application": "set",
         "data": "api_hangup_hook=lua %supload_recording.lua ${uuid} %s" % (FS_SCRIPTS, company_uuid)},
        {"application": "lua", "data": FS_SCRIPTS + "start_record.lua"},
    ] + company_recording_notice_actions(company_uuid, direction, notice, caller_number)


def get_calling_rules(db_name, company_uuid, user_uuid):
    """The company's rule and this person's own, read together and cached
    briefly, because this sits on the critical path of every outbound call.

    Deliberately NOT read from `companies.allow_country`. That column is written
    once at signup from the plan and is only ever changed by platform staff - it
    is the list of countries the plan entitles this company to choose from, not
    the choice an administrator made. Treating the entitlement as the rule would
    refuse calls nobody ever restricted.
    """
    key = "%s:%s" % (company_uuid, user_uuid)
    now = time.time()
    if key in _calling_rules_cache and (now - _calling_rules_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _calling_rules_cache[key]

    rules = {"restricted": False, "company_countries": set(),
             "person_allowed": None, "person_countries": set()}
    try:
        conn = get_db()
        with conn.cursor() as cur:
            # The company rule sits in that company's own database.
            if db_name:
                block = _as_object(
                    (company_section(db_name, "company_calling_permissions") or {}).get("international_calling")
                )
                # Only a literal true restricts. Absent, false or anything else
                # means no restriction, which is what every account has today.
                rules["restricted"] = block.get("restricted") is True
                rules["company_countries"] = _country_set(block.get("countries"))

            cur.execute("SELECT settings FROM users WHERE uuid = %s LIMIT 1", (user_uuid,))
            urow = cur.fetchone() or {}
            person = _as_object(_as_object(urow.get("settings")).get("international_calling"))
            allowed = person.get("allowed")
            # Absent, or anything that is not literally true/false, means
            # "follow the company" - there is one shape to read, not three.
            if allowed is True or allowed is False:
                rules["person_allowed"] = allowed
            rules["person_countries"] = _country_set(person.get("countries"))
    except Exception as e:
        # A lookup that fails must never stop calls going out. What this guards
        # against is theft over time, not one call, and a database hiccup
        # silencing a whole company's phones would be the worse failure.
        log("error", "calling rules lookup failed, allowing call: %s" % e)
        return {"restricted": False, "company_countries": set(),
                "person_allowed": None, "person_countries": set()}

    _calling_rules_cache[key] = rules
    _calling_rules_time[key] = now
    return rules


_room_phone_cache = {}
_room_phone_cache_time = {}


def room_phone_by_extension(company_uuid, extension):
    """A room phone reachable by dialling its extension: a desk phone with no
    owner whose SIP login is that extension. Returns its name, or None.

    The login may be the bare extension (a handset provisioned before logins
    carried a suffix) or the extension plus "_p" and a number, so both are
    matched. Read-only and never raises: a lookup failure means "not found",
    and the caller falls through to the wrong-number treatment it gives today.
    """
    if not company_uuid or not extension:
        return None
    key = (company_uuid, extension)
    now = time.time()
    if key in _room_phone_cache and (now - _room_phone_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _room_phone_cache[key]
    name = None
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT label, model, sip_username
                FROM sip_devices
                WHERE company_uuid = %s AND user_uuid IS NULL
                  AND (sip_username = %s OR sip_username LIKE %s)
                ORDER BY created_at ASC
                LIMIT 1
            """, (company_uuid, extension, extension + "\\_p%"))
            row = cur.fetchone()
        if row:
            name = str(row.get("label") or row.get("model") or extension)
    except Exception as e:
        log("warn", "room phone lookup failed: %s" % e, extension=extension, company=company_uuid)
        return None
    _room_phone_cache[key] = name
    _room_phone_cache_time[key] = now
    return name


_desk_logins_cache = {}
_desk_logins_cache_time = {}

# Options on every desk-phone leg: no comfort noise (see department_bridge_target)
# and an explicit codec list, because a browser caller already on opus would
# otherwise be passed through as opus-only and the handset answers 488.
DESK_LEG_OPTS = "suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional"  # see person_endpoints._DESK_OPTS


def desk_logins(company_uuid, extension):
    """The SIP logins of an extension's handsets, oldest first: "1000_p1",
    "1000_p2" - or the bare "1000" for a handset provisioned before logins
    carried a suffix. Empty when the extension has no handset.

    Why the router dials these one by one instead of the bare login (proved
    9 Sep 2026): the directory answers the bare login with a dial-string that
    fans out to every handset, comma separated, and FreeSWITCH honours that
    list only when the user/ leg is the ONLY leg of the bridge. Inside a
    bridge that already has two legs - browser plus desk phone, which is every
    person bridge - the leg is dialled "no-block" and the fan-out is cut to its
    first element, the bare login, which no handset registers any more. The
    desk phone then never rang on a colleague's call, in either direction.

    Read-only and never raises: a lookup failure returns [] and the caller
    dials the bare login as it always did.
    """
    if not company_uuid or not extension:
        return []
    key = (company_uuid, extension)
    now = time.time()
    if key in _desk_logins_cache and (now - _desk_logins_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return list(_desk_logins_cache[key])
    logins = []
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT sip_username
                FROM sip_devices
                WHERE company_uuid = %s AND deleted_at IS NULL
                  AND (sip_username = %s OR sip_username LIKE %s)
                ORDER BY created_at ASC, id ASC
            """, (company_uuid, extension, extension + "\\_p%"))
            for row in cur.fetchall():
                login = str(row.get("sip_username") or "").strip()
                if login and login not in logins:
                    logins.append(login)
    except Exception as e:
        log("warn", "desk phone logins lookup failed: %s" % e, extension=extension, company=company_uuid)
        return []
    _desk_logins_cache[key] = list(logins)
    _desk_logins_cache_time[key] = now
    return logins


def desk_legs(company_uuid, extension, domain, alone=False):
    """The desk-phone part of a bridge: one leg per handset login.

    `alone` says this is the ONLY leg of its bridge, and that distinction is the
    whole point. With no handset on file the leg can only be the bare
    user/<ext>, which nothing registers - every registration here is a browser
    `_web` one, and sofia_contact answers error/user_not_registered for every
    bare extension. Inside a bridge that has another leg it cannot answer AND it
    forks the bridge, which cuts the browser leg's fan-out to its first contact
    (proved 19 Sep 2026: alone -> all 3 contacts rang, forked -> only the first).
    So it is left out. Standing alone it is dialled exactly as before, because
    there FreeSWITCH honours the directory's fan-out - see desk_logins.
    """
    logins = desk_logins(company_uuid, extension)
    if not logins:
        if not alone:
            return ""
        logins = [extension]
    return ",".join("[%s]user/%s@%s" % (DESK_LEG_OPTS, login, domain) for login in logins)


def person_bridge_legs(company_uuid, extension, domain):
    """A person's browser leg, plus desk legs only when a handset is known.

    Replaces four hand-built f-strings that appended desk_legs() after a comma
    unconditionally. With no handset on file that added a leg which could never
    answer and which collapsed the browser's own fan-out; blanking it without
    this helper would leave a trailing comma.
    """
    web = "[suppress_cng=true]user/%s_web@%s" % (extension, domain)
    desk = desk_legs(company_uuid, extension, domain)
    return web + ("," + desk if desk else "")


def internal_target_by_extension(db_name, extension):
    """A menu or a group reachable by dialling its extension from inside the
    company. Returns (context, uuid, name) - the context being the one a menu
    key press would transfer into, so the same routing serves both - or None.
    Read-only, never raises: a lookup failure means "not found" and the caller
    gets the wrong-number treatment they get today."""
    if not db_name or not extension:
        return None
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT uuid, name FROM `%s`.ivrs WHERE extension = %%s LIMIT 1" % db_name, (extension,))
            row = cur.fetchone()
            if row and row.get("uuid"):
                return ("ivr", str(row["uuid"]), str(row.get("name") or ""))
            cur.execute("SELECT uuid, name FROM `%s`.ring_groups WHERE extension = %%s LIMIT 1" % db_name, (extension,))
            row = cur.fetchone()
            if row and row.get("uuid"):
                return ("department", str(row["uuid"]), str(row.get("name") or ""))
    except Exception as e:
        log("warn", "internal target lookup failed: %s" % e, extension=extension, db=db_name)
    return queue_by_extension(db_name, extension)


def queue_by_extension(db_name, extension):
    """A call queue reachable by its extension. Queues are not in MySQL: they
    live in the Mongo `queues` collection (id, name, extension, domain,
    company_uuid), which queue_media already opens for the hold audio. The
    queue's id is what the QUEUE route type carries, so the key press routing
    can take it as is. None on any failure."""
    if not db_name or not extension:
        return None
    try:
        from queue_media import _queues_collection
        collection = _queues_collection()
        if collection is None:
            return None
        domain = "%s.mycountrymobile.com" % db_name[len(DATABASE_PREFIX):] if db_name.startswith(DATABASE_PREFIX) else None
        query = {"extension": str(extension)}
        if domain:
            query["domain"] = domain
        doc = collection.find_one(query, {"_id": 1, "name": 1})
        if doc and doc.get("_id"):
            return ("queue", str(doc["_id"]), str(doc.get("name") or ""))
    except Exception as e:
        log("warn", "queue lookup by extension failed: %s" % e, extension=extension, db=db_name)
    return None


def international_transfer_allowed(db_name):
    """Whether this company allows transferring a live call to a number abroad.
    Stored at company_calling_permissions.transfers.allow_international (the
    screen writes it false whenever external transfers are off). Fail-open when
    unset or unreadable, like external_transfer_allowed."""
    try:
        transfers = _as_object(_as_object(company_section(db_name, "company_calling_permissions")).get("transfers"))
        if "allow_international" in transfers:
            return bool(transfers.get("allow_international"))
        return True
    except Exception:
        return True


def external_transfer_allowed(db_name):
    """Whether this company allows transferring a live call to an outside number.
    Stored at company_calling_permissions.transfers.allow_external. Defaults to
    True when unset or unreadable, so a company that never touched the setting
    behaves exactly as today (fail-open, the same direction as the calling
    rules)."""
    try:
        transfers = _as_object(_as_object(company_section(db_name, "company_calling_permissions")).get("transfers"))
        if "allow_external" in transfers:
            return bool(transfers.get("allow_external"))
        return True
    except Exception:
        return True


# An outside caller transferred to a person goes through a loopback into the
# `extension` transfer context. See patch_xfer_outside_caller_loopback.py.
XFER_VIA_LOOPBACK = str(os.environ.get("MCM_XFER_VIA_LOOPBACK", "1")).lower() not in ("0", "false", "no")
XFER_HOP_VARIABLE = "mcm_xfer_hop"


def is_outside_leg(params):
    """True only when the leg is known to be a carrier leg. Unknown -> False,
    which keeps today's direct bridge."""
    profile = str(params.get("variable_sofia_profile_name") or "").strip()
    channel = str(params.get("Channel-Name") or params.get("variable_channel_name") or "").strip()
    if profile:
        return profile != "internal"
    if channel.startswith("sofia/"):
        return not channel.startswith("sofia/internal/")
    return False


def outside_caller_transfer_hop(params, extension, domain, company_uuid):
    """Dialplan actions that hand an outside caller to `extension` through a
    loopback, or None to keep today's direct bridge."""
    if not XFER_VIA_LOOPBACK or not extension or not domain or not company_uuid:
        return None
    if str(params.get("variable_" + XFER_HOP_VARIABLE) or "").strip():
        return None
    if not is_outside_leg(params):
        return None
    legvars = ":".join([
        "%s=1" % XFER_HOP_VARIABLE,
        "sip_h_X-Domain=%s" % domain,
        "company_uuid=%s" % company_uuid,
        "origination_caller_id_number=%s" % _onnet_safe(params.get("Caller-Caller-ID-Number", "")),
        "origination_caller_id_name=%s" % _onnet_safe(params.get("Caller-Caller-ID-Name", "")),
    ])
    return [
        {"application": "set", "data": "hangup_after_bridge=true"},
        {"application": "set", "data": "continue_on_fail=true"},
        {"application": "bridge", "data": "[^^:%s]loopback/%s/extension" % (legvars, extension)},
    ]


def dialled_call_external_transfer_allowed(db_name):
    """Whether this company allows a call IT DIALLED to be handed to an outside
    number. Stored at company_calling_permissions.transfers.
    allow_outbound_call_external. Fail-open when unset or unreadable, like
    external_transfer_allowed - only an explicit false restricts."""
    try:
        transfers = _as_object(_as_object(company_section(db_name, "company_calling_permissions")).get("transfers"))
        if "allow_outbound_call_external" in transfers:
            return bool(transfers.get("allow_outbound_call_external"))
        return True
    except Exception:
        return True


# MCM_CALLER_ID_POLICY_V1: report mode unless CALLER_ID_POLICY_ENFORCE=enforce, the
# same convention PlanEntitlementGuard.js's PLAN_ENFORCE uses on the API
# side. Unset or anything but "enforce": would-have-replaced is logged and
# nothing about the call changes.
CALLER_ID_POLICY_ENFORCE = str(os.environ.get("CALLER_ID_POLICY_ENFORCE", "")).strip().lower() == "enforce"

# MCM_CALLER_ID_POLICY_V1: destinations this policy must never touch. The router
# has no emergency-routing branch of its own to hook into - grepping this
# file for "emergency" or "911" finds nothing but a phone number that
# happens to contain the digits - so this is a standalone, conservative
# allowlist rather than a reuse of an existing path.
EMERGENCY_DESTINATIONS = ("911", "933", "112", "999", "000", "111", "110", "108", "100")


def is_emergency_destination(dest_clean):
    return str(dest_clean or "").strip() in EMERGENCY_DESTINATIONS


def hidden_caller_id_allowed(db_name):
    """Whether this company allows a user's outbound calls to present a
    withheld caller ID. Stored at company_calling_permissions.caller_id.
    allow_hidden (Company Calling Permissions screen: "Allow hidden caller
    ID"). Fail-open when unset or unreadable, the same direction as
    external_transfer_allowed and its siblings above."""
    try:
        caller_id_rules = _as_object(_as_object(
            company_section(db_name, "company_calling_permissions")).get("caller_id"))
        if "allow_hidden" in caller_id_rules:
            return bool(caller_id_rules.get("allow_hidden"))
        return True
    except Exception:
        return True


def office_or_group_caller_id_allowed(db_name):
    """Whether this company allows a user's outbound calls to present an
    office/group number they are not personally assigned. Stored at
    company_calling_permissions.caller_id.allow_office_or_group_number
    (Company Calling Permissions screen: "Allow office/group number as
    caller ID"). Fail-open when unset or unreadable, the same direction as
    external_transfer_allowed and its siblings above."""
    try:
        caller_id_rules = _as_object(_as_object(
            company_section(db_name, "company_calling_permissions")).get("caller_id"))
        if "allow_office_or_group_number" in caller_id_rules:
            return bool(caller_id_rules.get("allow_office_or_group_number"))
        return True
    except Exception:
        return True


def caller_id_policy_gate(site_rule, caller_id, own_did, company_uuid, db_name,
                          caller_ext, dest, domain):
    """(site_rule, caller_id), filtered for the two caller-ID controls.

    site_rule is site_caller_id_rule()'s own return value, read once by the
    caller and passed in here so this function, site_caller_id_actions() and
    the C12 caller-ID-name override all act on the SAME decision - reading
    it twice could see two different rows on two different requests.

    Two refusals, both a presentation swap, never a hangup, and never for an
    emergency destination:

      hidden   site_rule's type is BLANK (the only place in this router that
               withholds a caller ID - see WITHHELD_CALLER_NAME above) and
               hidden_caller_id_allowed() is False. The BLANK rule is
               dropped; the number is whatever it was already resolved to
               before this rule - the caller's own DID when they have one,
               the company default otherwise - which is exactly "not
               hidden", with no separate substitution needed.

      office   caller_id is a DID this company owns (company_owns_did - the
               same ownership test display_number's "R" rule and the
               campaign override already use) and is NOT own_did
               (users.caller_id, the column build_user_dialplan reads at its
               own top before any fallback), and
               office_or_group_caller_id_allowed() is False. own_did is
               substituted. No own_did means nothing to substitute, so this
               check is skipped rather than forced.
    """
    if is_emergency_destination(dest):
        return site_rule, caller_id

    would_be_hidden = bool(site_rule) and site_rule.get("type") == "BLANK"
    if would_be_hidden and not hidden_caller_id_allowed(db_name):
        if CALLER_ID_POLICY_ENFORCE:
            log("warn", "hidden caller id refused by company policy",
                src=caller_ext, dst=dest, domain=domain)
            site_rule = None
        else:
            log("info", "caller-id policy report mode: would have replaced "
                        "(hidden caller id refused by company policy)",
                src=caller_ext, dst=dest, domain=domain)

    is_office_or_group = (bool(own_did) and caller_id != own_did
                          and company_owns_did(company_uuid, caller_id))
    if is_office_or_group and not office_or_group_caller_id_allowed(db_name):
        if CALLER_ID_POLICY_ENFORCE:
            log("warn", "office/group caller id refused by company policy",
                src=caller_ext, dst=dest, domain=domain, was=caller_id, now=own_did)
            caller_id = own_did
        else:
            log("info", "caller-id policy report mode: would have replaced "
                        "(office/group caller id refused by company policy)",
                src=caller_ext, dst=dest, domain=domain, number=caller_id)

    return site_rule, caller_id


def build_user_dialplan(params, user, domain, transfer=False, transfer_dialled=False):
    """`transfer` says this destination was reached by transferring a live
    call, so the leg being routed is the other party rather than the person
    who dialled. Everything about the routing is the same; what changes is
    that a bridge which fails must not end the call. Default False: every
    existing caller comes out byte for byte as it does today."""
    dest = params.get("Hunt-Destination-Number", params.get("Caller-Destination-Number", ""))
    context = params.get("Caller-Context", params.get("Hunt-Context", "default"))
    caller_ext = user["extension"]
    caller_name = user.get("name", caller_ext)
    caller_id = user.get("caller_id") or get_caller_did(user["company_uuid"]) or caller_ext
    company_uuid = user["company_uuid"]
    caller_id = campaign_caller_id_override(params, company_uuid, caller_id)
    # Read once per call rather than inside the list, which is built more than
    # once on some paths. The reader caches anyway, but a call that changes its
    # mind halfway through would be worse than a slightly stale one.
    outbound_recording_mode = effective_recording_policy(
        domain_to_dbname(domain), company_uuid, user.get("site_uuid"), user_uuid=user["uuid"])
    user_uuid = user["uuid"]

    dest_clean = strip_suffix(dest)
    is_extension = re.match(r'^\d{3,5}$', dest_clean)

    # Listening to your own messages. The light on the phone says there is
    # something waiting; this is the thing a person does about it. *97 is what
    # the industry has settled on for "my own mailbox", and it is what the
    # Message key on every handset we provision is pointed at.
    #
    # Only the caller's OWN messages, never the company's. That distinction was
    # impossible until `vm_target_extension` recorded whose mailbox a message
    # was left in; the switch's old menu asked by company and would have played
    # everyone's messages to whoever dialled in.
    if dest_clean == VOICEMAIL_CODE:
        db_name = domain_to_dbname(domain)
        messages = unread_messages(get_db(), db_name, caller_ext, log=log)
        rollout = voicemail_pin_rollout(company_uuid)
        # MCM_C14_SWITCH_POLICY_PARITY: the person's own office rule, where the office has
        # one. A company with no office row and no stored rule reads exactly the
        # company minimum it reads today.
        pin_rule, pin_rule_source = effective_voicemail_pin_rule(
            company_uuid, db_name, user.get("site_uuid"))
        minimum_pin_length = pin_rule["min_length"]
        pin_hash, pin_state = voicemail_pin_digest(
            company_uuid, user_uuid, minimum_pin_length, pin_rule)
        compliant = pin_state == "configured"
        mandatory_missing = rollout["active"] and not compliant
        if mandatory_missing:
            # A weak legacy PIN may still be challenged before enforcement, but
            # can never satisfy a company minimum once the scheduled gate opens.
            pin_hash = None
        configured_unverifiable = pin_state in ("pepper-unavailable", "pepper-invalid")
        pin_required = bool(pin_hash) or configured_unverifiable or rollout["active"]
        message_ids = ",".join(str(i) for i, _ in messages)
        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "set", "data": f"user_uuid={user_uuid}"},
            {"application": "set", "data": "local_call_flag=Y"},
            # Not a voicemail being left: this is someone listening to theirs.
            # Without this the call would be filed as a message to themselves.
            {"application": "set", "data": "is_voicemail=N"},
            # The stored PIN never enters the XML. FreeSWITCH receives only a
            # peppered digest and compares it inside verify-voicemail-pin.lua.
            {"application": "set", "data": "vm_pin_required=%s" % ("Y" if pin_required else "N")},
            {"application": "set", "data": "vm_pin_hash=%s" % (pin_hash or "")},
            {"application": "set", "data": "vm_pin_missing=%s" % ("Y" if mandatory_missing else "N")},
            {"application": "set", "data": "vm_pin_policy_version=%d" % rollout["version"]},
            {"application": "set", "data": f"vm_company_uuid={company_uuid}"},
            {"application": "set", "data": f"vm_extension={caller_ext}"},
            {"application": "set", "data": f"vm_message_ids={message_ids}"},
            # Authentication happens before playback. On success this script
            # marks only this mailbox's listed messages read through the
            # authenticated local API; on failure it hangs up and playback
            # cannot continue.
            {"application": "lua", "data": FS_SCRIPTS + "verify-voicemail-pin.lua"},
        ] + inbox_actions(company_uuid, messages)
        log("info", "voicemail inbox", extension=caller_ext, domain=domain,
            messages=len(messages), pin_state=pin_state,
            pin_minimum=minimum_pin_length, pin_rule_source=pin_rule_source,
            pin_policy_version=rollout["version"],
            pin_enforcement_active=rollout["active"], mark_read="after-authentication")
        return build_internal_xml(context, "voicemail-inbox", actions)

    # Call park and pickup. *70 parks the call in the company's lot on the
    # first free slot 71-79 and reads the slot number out; *71..*79 picks the
    # call up from that slot. The lot is per company, so tenants never see each
    # other's parked calls. A parked call hears the lot's hold music and comes
    # back to whoever picks it up; nothing here touches ordinary numbers.
    park = re.match(r'^\*7([0-9])$', dest_clean)
    if park:
        lot = "park-%s" % domain
        slot = "7" + park.group(1)  # *71 -> slot 71; *70 is the auto park
        common = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "set", "data": f"user_uuid={user_uuid}"},
            {"application": "set", "data": "local_call_flag=Y"},
            {"application": "set", "data": "valet_announce_slot=true"},
            {"application": "answer", "data": ""},
        ]
        if slot == "70":
            log("info", "park", src=caller_ext, lot=lot, domain=domain)
            actions = common + [{"application": "valet_park", "data": f"{lot} auto in 71 79"}]
            return build_internal_xml(context, "park-auto", actions)
        state = park_slot_state(lot, slot)
        if state == "empty":
            # Nothing to pick up: say so and release the caller. valet_park
            # would have parked THEM in the free slot instead.
            log("info", "park pickup: nothing parked on that slot",
                src=caller_ext, lot=lot, slot=slot, domain=domain)
            actions = common + [
                {"application": "playback", "data": CALLIE_IVR + f} for f in PARK_EMPTY_PROMPTS
            ] + [{"application": "hangup", "data": "NORMAL_CLEARING"}]
            return build_internal_xml(context, "park-pickup-empty-%s" % slot, actions)
        log("info", "park pickup", src=caller_ext, lot=lot, slot=slot, domain=domain,
            slot_state=state or "unknown")
        actions = common + [{"application": "valet_park", "data": f"{lot} {slot}"}]
        return build_internal_xml(context, "park-pickup-%s" % slot, actions)

    # Transfer straight to voicemail. *99<ext> drops the caller into that
    # extension's mailbox without ringing them first - the console's "Transfer
    # to voicemail" sends this. Reuses the proven voicemail block (greeting +
    # save-voicemail.lua) that an unanswered call already uses.
    vm = re.match(r'^\*99(\d{2,5})$', dest_clean)
    if vm:
        vm_ext = vm.group(1)
        # Only a real extension has a mailbox. An unknown one gets the refusal
        # an unknown extension gets when dialled, so a mis-typed *99 never
        # records a message nobody can play. (Room phones have no mailbox.)
        if not lookup_user_by_extension(domain, vm_ext):
            log("warn", "transfer to voicemail for unknown extension",
                src=caller_ext, dst=vm_ext, domain=domain)
            return build_internal_xml(context, "unknown-ext-%s" % vm_ext, [
                {"application": "set", "data": "call_blocked=unknown-extension"},
                {"application": "hangup", "data": "NO_ROUTE_DESTINATION"},
            ])
        log("info", "transfer to voicemail", src=caller_ext, dst=vm_ext, domain=domain)
        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "set", "data": f"user_uuid={user_uuid}"},
            {"application": "set", "data": "local_call_flag=Y"},
            {"application": "set", "data": f"accountcode={company_uuid}"},
            {"application": "set", "data": f"vm_target_extension={vm_ext}"},
            {"application": "answer", "data": ""},
        ] + person_greeting_actions(company_uuid, vm_ext) + voicemail_limit_actions(company_uuid) + [
            {"application": "lua", "data": FS_SCRIPTS + "save-voicemail.lua"},
        ]
        return build_internal_xml(context, f"vm-{vm_ext}", actions)

    if is_extension:
        dest_user = lookup_user_by_extension(domain, dest_clean)
        if dest_user:
            log("info", "transfer" if transfer else "internal call",
                src=caller_ext, dst=dest_clean, domain=domain)
            ring_seconds = company_ring_seconds(domain_to_dbname(domain), company_uuid)

            # An outside caller cannot be bridged straight to a browser phone
            # (fails at once, NORMAL_UNSPECIFIED); route them the way an inbound
            # call to this person goes.
            hop = outside_caller_transfer_hop(params, dest_clean, domain, company_uuid) if transfer else None
            if hop:
                log("info", "transfer of an outside caller, via loopback", dst=dest_clean,
                    domain=domain, profile=params.get("variable_sofia_profile_name", ""))
                return build_internal_xml(context, f"xfer-hop-{dest_clean}",
                                          hop + transfer_fallback_actions(company_uuid, domain, dest_clean, ring_seconds))

            # A colleague dialling this person direct never consulted their
            # rules: person_call_plan ran on the inbound (DID) path and on
            # transfers, and nowhere else. So Do not disturb, Busy, forward-all
            # and personal hours all applied to the outside world and not to the
            # people sitting next to you. It asks now, flagged as an internal
            # caller, which is what lets Busy hold colleagues back while
            # customers still ring.
            #
            # Wrapped: a rule that cannot be read leaves the call exactly as it
            # behaves today, which is to ring the person.
            try:
                internal_plan = person_call_plan(
                    person_record(company_uuid, dest_clean), dest_clean, ring_seconds,
                    internal=True, domain=domain)
                internal_route = internal_plan.get("reroute")
            except Exception as e:
                log("error", "person rules could not be judged for an internal call, "
                             "ringing as today: %s" % e, dst=dest_clean)
                internal_plan, internal_route = None, None

            # A rule that points back at the caller cannot be carried out: the
            # switch would bridge the caller to their own extension, no leg is
            # created, and nobody rings. Seen live 19 Sep 2026 (ext 5208
            # forwarded everything to ext 1000 while 1000 was the caller). The
            # caller goes to the voicemail of the person they actually dialled.
            if (internal_route and internal_route.get("type") == "EXTENSION"
                    and _person_value(internal_route.get("value"))
                        == _person_value(caller_ext)):
                log("warn", "person rule points back at the caller, sending to the "
                            "dialled person's voicemail instead",
                    src=caller_ext, dst=dest_clean,
                    rule=(internal_plan or {}).get("rule"))
                internal_route = _own_voicemail(dest_clean)

            if internal_route:
                log("info", "person rule applied to an internal call",
                    rule=internal_plan.get("rule"), src=caller_ext, dst=dest_clean,
                    to_type=internal_route.get("type"), to_value=internal_route.get("value"))
                reroute_actions = person_after_ring_actions(
                    internal_route, dest_clean, domain, company_uuid)
                if reroute_actions:
                    return build_internal_xml(context, f"user-{dest_clean}", [
                        {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                        {"application": "set", "data": f"company_uuid={company_uuid}"},
                        {"application": "set", "data": f"user_uuid={user_uuid}"},
                        {"application": "set", "data": f"call_dialed=Y"},
                        {"application": "set", "data": f"local_call_flag=Y"},
                        {"application": "set", "data": f"effective_caller_id_name={caller_name}"},
                        {"application": "set", "data": f"effective_caller_id_number={caller_ext}"},
                    ] + reroute_actions)
                # Nothing usable to route to: ring them as before rather than
                # dropping a colleague's call on a rule we cannot carry out.
                log("warn", "person rule for an internal call had no usable destination, "
                            "ringing as today", dst=dest_clean, rule=internal_plan.get("rule"))

            # The person's own devices, order and ring time (person_endpoints).
            # Anything unreadable leaves person_bridge empty and the fixed
            # browser-plus-desk-phone pair below rings as it always has.
            person_bridge = None
            try:
                if internal_plan and internal_plan.get("endpoints"):
                    person_bridge = render_bridge(internal_plan["endpoints"], dest_clean, domain,
                                                  external=person_external_leg(company_uuid),
                                                  logins=desk_logins(company_uuid, dest_clean)) or None
                    ring_seconds = int(internal_plan.get("ring_seconds") or ring_seconds)
                    if internal_plan["endpoints"].get("source") == "rows":
                        log("info", "person devices", src=caller_ext, dst=dest_clean,
                            plan=describe_endpoints(internal_plan["endpoints"]))
            except Exception as e:
                log("error", "person devices could not be read, ringing as today: %s" % e, dst=dest_clean)
                person_bridge = None

            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": f"user_uuid={user_uuid}"},
                {"application": "set", "data": f"call_dialed=Y"},
                {"application": "set", "data": f"local_call_flag=Y"},
                {"application": "set", "data": f"effective_caller_id_name={caller_name}"},
                {"application": "set", "data": f"effective_caller_id_number={caller_ext}"},
                {"application": "set", "data": f"call_timeout={ring_seconds}"},
                {"application": "set", "data": "continue_on_fail=true"},
                # The colleague's browser phone answers 180 Ringing with no
                # media, and the caller's browser plays no tone of its own, so
                # the caller heard silence until somebody picked up. Generate
                # the ring tone towards the caller from the moment the call is
                # placed (US cadence: 2 s on, 4 s off).
                {"application": "set", "data": "ringback=%(2000,4000,440,480)"},
                {"application": "set", "data": "instant_ringback=true"},
                # Without this a call that DOES connect falls through into
                # the fallback below the moment the two of them hang up, and
                # the caller who has just finished talking hears a voicemail
                # beep. `continue_on_fail` above is the other half: it is what
                # lets a bridge that never connected reach that fallback at all.
                {"application": "set", "data": "hangup_after_bridge=true"},
                {"application": "bridge", "data": person_bridge or person_bridge_legs(company_uuid, dest_clean, domain)},
                # Direct calls used to end here: a colleague who was offline,
                # busy or away gave the caller an instant failure (5 Sep 2026
                # test: USER_NOT_REGISTERED in under a second). They now land
                # where a transfer lands - the person's after-ring rule, and
                # their voicemail by default.
            ] + transfer_fallback_actions(company_uuid, domain, dest_clean, ring_seconds)
            return build_internal_xml(context, f"user-{dest_clean}", actions)

    # Not a person: a menu or a group has an extension on its screen too, and
    # people dial them. Route exactly as a menu key press to the same target
    # would, then hand the dialplan back under the context the switch asked for.
    if is_extension:
        target = internal_target_by_extension(domain_to_dbname(domain), dest_clean)
        if target:
            ctx_name, target_uuid, target_name = target
            log("info", "internal call to a %s" % ctx_name, src=caller_ext, dst=dest_clean,
                target=target_name, domain=domain)
            handed = dict(params)
            handed["variable_sip_h_X-DID"] = dest_clean
            xml = build_transfer_dialplan(handed, ctx_name, target_uuid, domain)
            return xml.replace('<context name="%s">' % ctx_name, '<context name="%s">' % context, 1)

    # A room phone: a handset in a meeting room or a reception with an
    # extension of its own and nobody to own it. Tried after people, menus,
    # groups and queues, so nothing that already answers this extension
    # changes. It has no voicemail and no rules of its own, so an unanswered
    # call ends rather than landing anywhere.
    if is_extension:
        room_name = room_phone_by_extension(company_uuid, dest_clean)
        if room_name:
            ring_seconds = company_ring_seconds(domain_to_dbname(domain), company_uuid)
            log("info", "internal call to a room phone", src=caller_ext, dst=dest_clean,
                room=room_name, domain=domain)
            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": f"user_uuid={user_uuid}"},
                {"application": "set", "data": "call_dialed=Y"},
                {"application": "set", "data": "local_call_flag=Y"},
                {"application": "set", "data": f"effective_caller_id_name={caller_name}"},
                {"application": "set", "data": f"effective_caller_id_number={caller_ext}"},
                {"application": "set", "data": f"call_timeout={ring_seconds}"},
                {"application": "set", "data": "ringback=%(2000,4000,440,480)"},
                {"application": "set", "data": "instant_ringback=true"},
                {"application": "set", "data": "hangup_after_bridge=true"},
                {"application": "bridge", "data": desk_legs(company_uuid, dest_clean, domain, alone=True)},
            ]
            return build_internal_xml(context, f"room-{dest_clean}", actions)

    # A short internal number that matches nobody is a wrong number, not a call
    # somebody meant to pay for. Without this it falls through to the carrier,
    # which dials whatever those digits mean on the public network and bills it.
    if is_extension:
        log("warn", "unknown extension, refusing to dial out",
            src=caller_ext, dst=dest_clean, domain=domain)
        actions = [
            {"application": "set", "data": "call_blocked=unknown-extension"},
            {"application": "hangup", "data": "NO_ROUTE_DESTINATION"},
        ]
        return build_internal_xml(context, "unknown-ext-%s" % dest_clean, actions)

    # Is this person allowed to call this country? Checked before the carrier is
    # picked, so a refused call never reaches a provider.
    rules = get_calling_rules(domain_to_dbname(domain), company_uuid, user_uuid)
    # Ranges that are not countries - satellite and "international networks" -
    # are refused whatever the company's country list says, because that list
    # is empty everywhere and "empty means allow" is the right reading for
    # ordinary countries and the wrong one for a range that exists to pay
    # whoever answers. See toll_fraud.py.
    refusal = high_risk_refusal(dest, rules.get("allowed_global_ranges"))
    if refusal:
        log("warn", "outbound call refused, high-risk range", src=caller_ext, dst=dest,
            domain=domain, company=company_uuid, reason=refusal)
        actions = [
            {"application": "set", "data": "call_blocked=high-risk-range"},
            {"application": "hangup", "data": "CALL_REJECTED"},
        ]
        return build_internal_xml(context, "blocked-%s" % dest, actions)

    refusal = international_refusal(dest, caller_id, rules)
    if refusal:
        log("warn", "outbound call refused", src=caller_ext, dst=dest,
            domain=domain, reason=refusal)
        actions = [
            {"application": "set", "data": "call_blocked=international"},
            # No prompt is played: this installation ships no sound files, and a
            # playback that cannot find its audio fails the call in a way that
            # looks like a fault rather than a decision. The rejection cause is
            # what the phone shows.
            {"application": "hangup", "data": "CALL_REJECTED"},
        ]
        return build_internal_xml(context, "blocked-%s" % dest, actions)

    # External-transfer policy, enforced on the switch and not just in the app.
    # Only on the transfer path (a live call being sent to an outside number);
    # ordinary outbound calls are never affected. Fail-open: an unreadable
    # setting allows the transfer, exactly as today.
    if transfer and not external_transfer_allowed(domain_to_dbname(domain)):
        log("warn", "external transfer refused by company policy",
            src=caller_ext, dst=dest, domain=domain)
        actions = [
            {"application": "set", "data": "call_blocked=external-transfer-not-allowed"},
            {"application": "hangup", "data": "CALL_REJECTED"},
        ]
        return build_internal_xml(context, "xfer-blocked-%s" % dest, actions)

    # The third transfer rule: a call WE dialled, handed on to an outside number.
    # `transfer_dialled` comes from the dispatch, which knows because the moved
    # leg still carries the agent's own username. Fail-open, like its siblings.
    if transfer and transfer_dialled and not dialled_call_external_transfer_allowed(domain_to_dbname(domain)):
        log("warn", "external transfer of a dialled call refused by company policy",
            src=caller_ext, dst=dest, domain=domain)
        actions = [
            {"application": "set", "data": "call_blocked=dialled-call-external-transfer-not-allowed"},
            {"application": "hangup", "data": "CALL_REJECTED"},
        ]
        return build_internal_xml(context, "xfer-blocked-dialled-%s" % dest, actions)

    # The international sub-switch: external transfers allowed, but not abroad.
    # "Abroad" is judged by the module's own international_refusal against the
    # company's number, with a forced-restricted rule set, so an extension, a
    # domestic number or one we cannot place are never refused here.
    if transfer and not international_transfer_allowed(domain_to_dbname(domain)):
        abroad = international_refusal(dest, get_caller_did(company_uuid) or "",
                                       {"restricted": True, "company_countries": set(), "person_allowed": None})
        if abroad:
            log("warn", "international transfer refused by company policy",
                src=caller_ext, dst=dest, domain=domain)
            actions = [
                {"application": "set", "data": "call_blocked=international-transfer-not-allowed"},
                {"application": "hangup", "data": "CALL_REJECTED"},
            ]
            return build_internal_xml(context, "xfer-blocked-intl-%s" % dest, actions)

    provider = get_outbound_provider()
    if not provider:
        log("error", "no outbound provider found")
        return NOT_FOUND_TPL

    provider_ip = provider["host_ip_outbound"]
    formatted_dest = format_outbound_number(dest, provider)

    # site_caller_id: the location's rule. Read after the country check, which
    # judges the person's OWN number and is left as it is, and before the
    # carrier leg is built, so the log line, the effective_caller_id_number
    # set and the From of the bridge all carry the number the rule chose.
    # display_number: the company rule for "the number people see", then the
    # person's own. Read before the location rule so a location that sets its
    # own caller ID still wins.
    caller_id = display_number_caller_id(
        domain_to_dbname(domain), company_uuid, user_uuid, user.get("site_uuid"), caller_id)
    # MCM_CALLER_ID_POLICY_V1: the two Company Calling Permissions caller-ID
    # controls, applied to the SAME rule and number that site_caller_id_actions
    # and the C12 name override use below - read once here rather than twice.
    site_rule, caller_id = caller_id_policy_gate(
        site_caller_id_rule(user.get("site_uuid"), company_uuid), caller_id,
        user.get("caller_id"), company_uuid, domain_to_dbname(domain),
        caller_ext, dest, domain)
    site_actions, caller_id = site_caller_id_actions(site_rule, caller_id, company_uuid)
    # C12: the company default, and this number's override of it. Appended
    # after the location rule and returning [] whenever that rule already
    # set a name or withheld caller ID, so an explicit instruction about
    # this office always wins and "neither set" is exactly today.
    site_actions = site_actions + c12_caller_id_name.caller_id_name_actions(
        site_rule,
        c12_caller_id_name.number_caller_id_name(get_db, log, company_uuid, caller_id),
        c12_caller_id_name.company_caller_id_name(get_db, log, company_uuid))

    log("info", "outbound call", src=caller_ext, dst=dest, domain=domain,
        caller_id=caller_id, provider=provider["name"],
        formatted=formatted_dest, provider_ip=provider_ip)

    # Nothing counted outbound calls: the channel limit guards calls coming IN
    # to a customer's numbers, so one stolen password could open as many
    # carrier legs as the machine would carry, for as long as nobody noticed.
    # Counted here, in the path a registered handset takes. Campaign traffic
    # goes through build_campaign_dialplan and is deliberately not counted:
    # a dialler is started by the server and cannot be reached with a stolen
    # handset password.
    fraud_guard = []
    if is_international(dest, caller_id):
        fraud_guard = international_limit_actions(
            company_uuid, rules.get("international_limit"))
        if fraud_guard:
            log("info", "international call counted against the company ceiling",
                src=caller_ext, dst=dest, company=company_uuid)

    # A number hosted here is reached inside the switch; anything else, and any
    # unexpected condition, goes to the carrier exactly as before.
    onnet = onnet_leg(dest, caller_id, caller_name, params)

    actions = fraud_guard + [
        # On an on-net call this must NOT be exported. `export` reaches the
        # loopback B-leg, and extract_domain() reads variable_sip_h_X-Domain
        # FIRST, so the destination number's routing would be resolved in the
        # CALLER's tenant (seen live 19 Sep 12:35: 18328476880, company
        # dfbe9cc3/domain 1789463825330, routed with domain 1789461747750).
        # The on-net leg carries the destination's own domain explicitly.
        {"application": ("set" if onnet else "export"), "data": f"sip_h_X-Domain={domain}"},
        {"application": "set", "data": f"company_uuid={company_uuid}"},
        {"application": "set", "data": f"user_uuid={user_uuid}"},
        {"application": "set", "data": f"call_dialed=Y"},
        {"application": "set", "data": f"effective_caller_id_name={caller_name}"},
        {"application": "set", "data": f"effective_caller_id_number={caller_id}"},
    ] + site_actions + [
        {"application": "export", "data": f"sip_h_X-Billable=Y"},
        {"application": "export", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
    ] + ([] if onnet else [
        # Kamailio routes on X-Outbound, and `export` reaches every child
        # channel. On an on-net call it would ride the loopback all the way to
        # the INVITE toward the callee's BROWSER, and Kamailio would send that
        # to the carrier branch and try to DNS-resolve a WebRTC <id>.invalid
        # host that no DNS can ever answer. That is exactly what broke browser
        # delivery on 19 Sep between 10:11 and 11:28. An on-net call has no
        # carrier leg, so the header has no job here.
        {"application": "export", "data": f"sip_h_X-Outbound=Y"},
        {"application": "export", "data": f"sip_h_X-Outbound-Row-Owner={company_uuid}"},
    ]) + [
        {"application": "set", "data": f"provider_uuid={provider['uuid']}"},
        {"application": "set", "data": "call_timeout=60"},
        {"application": "set", "data": "continue_on_fail=true"},
        {"application": "set", "data": "hangup_after_bridge=true"},
        # No outgoing call may outlive 4 hours; stuck carrier legs used to hang for days.
        {"application": "sched_hangup", "data": "+14400 ALLOTTED_TIMEOUT"},
    ] + (recording_actions(company_uuid, "outbound")
         if (should_record(outbound_recording_mode, "outbound")
             or should_record(coaching_recording_mode(domain_to_dbname(domain), caller_ext), "outbound")) else []) + (ondemand_actions(company_uuid, "self") if company_on_demand_enabled(domain_to_dbname(domain)) else []) + [
        {"application": "bridge", "data": onnet or outbound_dialstring(provider, dest, caller_id)},
    ]
    return build_internal_xml(context, (f"onnet-{dest}" if onnet else f"outbound-{dest}"), actions)


# ---------------------------------------------------------------------------
# Menu key presses and department ringing.
#
# When a caller presses a key, the menu transfers the same call into a context
# named after the target type - queue, extension, number, voicemail, ivr,
# message, department - with the target as the destination number. The routing
# for each of those targets already exists in the inbound path, so a
# transferred call is handed to it as if a number pointed straight at the
# target, with two differences: no channel limit is applied again (the call
# already holds its slot), and opening hours are not re-judged (the caller is
# already inside the company's routing; re-judging would send an after-hours
# caller straight back into the menu that just answered them).
# ---------------------------------------------------------------------------

TRANSFER_CONTEXTS = {
    "queue": "QUEUE",
    "extension": "EXTENSION",
    "number": "PHONE",
    "voicemail": "VOICEMAIL",
    "ivr": "IVR",
    "message": "GREETING",
    "department": "DEPARTMENT",
    "ai": "AI",
}

# The context a route type transfers into - the same table read the other way.
# Used when a department's ring fails over to another target.
CONTEXT_FOR_ROUTE = {route: ctx for ctx, route in TRANSFER_CONTEXTS.items() if route != "AI"}
CONTEXT_FOR_ROUTE["NUMBER"] = "number"
CONTEXT_FOR_ROUTE["MESSAGE"] = "message"

DEPARTMENT_DEFAULT_TIMEOUT = 20
DEPARTMENT_TIMEOUT_RANGE = (5, 120)

_company_by_db_cache = {}
_company_by_db_cache_time = {}


def company_uuid_for_db(db_name):
    """The company that owns a tenant database, or None if it cannot be read."""
    name = str(db_name or "").strip()
    if not name:
        return None
    now = time.time()
    if name in _company_by_db_cache and (now - _company_by_db_cache_time.get(name, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _company_by_db_cache[name]
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT uuid FROM companies WHERE db_name = %s LIMIT 1", (name,))
            row = cur.fetchone() or {}
            uuid = str(row.get("uuid") or "").strip() or None
    except Exception as e:
        log("error", "company lookup by database failed: %s" % e, db=name)
        return None
    _company_by_db_cache[name] = uuid
    _company_by_db_cache_time[name] = now
    return uuid


# A menu key that also says what the caller needs ("press 2 for Spanish")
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


def menu_key_outside_refusal(db_name, company_uuid, number):
    """Why a menu key may not send this caller to an outside number, or None.

    (code, reason) when refused. Order: the company's own switch (a stored
    False refuses; unset allows, so a tenant that never opened the screen
    behaves as today), then "own country only", then the same refusals an
    unattended after-ring outside number gets (high-risk ranges, the company's
    international ceiling). Anything that stops the rules being judged refuses:
    this is an unattended carrier call the company pays for.
    """
    try:
        perms = _as_object(_as_object(company_section(db_name, "company_calling_permissions")).get("ivr_external_forwarding"))
        if "allowed" in perms and not perms.get("allowed"):
            return ("menu-external-not-allowed", "this company does not let a menu key reach an outside number")
        digits = re.sub(r"\D", "", str(number or ""))
        if perms.get("domestic_only") is True and len(digits) > INTERNAL_MAX_DIGITS:
            candidates = countries_of_number(number)
            home = countries_of_number(get_caller_did(company_uuid) or "")
            if candidates and home and not (candidates & home):
                return ("menu-external-abroad", "this company's menus may only reach numbers in its own country")
        rules = get_calling_rules(db_name, company_uuid, None)
        reason = high_risk_refusal(number, rules.get("allowed_global_ranges"))
        if reason:
            return ("high-risk-range", reason)
        reason = international_refusal(number, get_caller_did(company_uuid) or "", rules)
        if reason:
            return ("international", reason)
    except Exception as e:
        return ("menu-external-unjudged", "calling rules could not be judged: %s" % e)
    return None


def build_transfer_dialplan(params, context, dest, domain):
    """A call a menu key (or a department failover) transferred into one of
    the TRANSFER_CONTEXTS. Routed by the inbound builder as if a number pointed
    straight at the target; see the note above."""
    route_type = TRANSFER_CONTEXTS.get(context)
    value, selected_skill = split_menu_skill(dest)
    if selected_skill and route_type != "QUEUE":
        # Only a queue can act on a skill; anything else routes on the target alone.
        selected_skill = ""
    if route_type == "AI":
        # The switch has no AI branch, and returning "not found" made the call
        # fail outright - dead air for the caller and an error in the report.
        # Refuse the way a menu key to a barred outside number is refused a few
        # lines below: answer, say so, hang up cleanly, and leave a marker the
        # reports can count. No destination is invented here; three saved menus
        # still carry such a key and where those callers should go is a choice
        # for whoever owns the menu.
        log("warn", "menu key points at an AI callback, which the switch cannot run",
            context=context, value=value)
        actions = [
            {"application": "set", "data": "call_blocked=menu-ai-not-available"},
            {"application": "answer", "data": ""},
            {"application": "playback", "data": CALLIE_IVR + "ivr-im_sorry.wav"},
            {"application": "playback", "data": CALLIE_IVR + "ivr-call_cannot_be_completed_as_dialed.wav"},
            {"application": "hangup", "data": "CALL_REJECTED"},
        ]
        return build_internal_xml(context, "menu-ai-%s" % (value or "unset"), actions)
    if not route_type or not value:
        log("warn", "transfer with no destination", context=context)
        return NOT_FOUND_TPL

    company_uuid = str(params.get("variable_company_uuid")
                       or params.get("variable_sip_h_X-Billing-Owner-UUID") or "").strip()
    db_name = ""
    if domain:
        db_name = DATABASE_PREFIX + str(domain).split(".")[0]
    if not company_uuid and db_name:
        company_uuid = company_uuid_for_db(db_name) or ""
    if not company_uuid or not db_name:
        log("error", "transfer cannot be placed, company unknown", context=context, value=value, domain=domain)
        return NOT_FOUND_TPL

    if route_type == "PHONE":
        # A menu key that dials out is a toll-fraud route unless the company
        # has allowed it; the browser only hides the option, the switch decides.
        refused = menu_key_outside_refusal(db_name, company_uuid, value)
        if refused:
            code, reason = refused
            log("warn", "menu key to an outside number refused", context=context, dst=value,
                company=company_uuid, reason=reason)
            actions = [
                {"application": "set", "data": "call_blocked=%s" % code},
                {"application": "answer", "data": ""},
                {"application": "playback", "data": CALLIE_IVR + "ivr-im_sorry.wav"},
                {"application": "playback", "data": CALLIE_IVR + "ivr-call_cannot_be_completed_as_dialed.wav"},
                {"application": "hangup", "data": "CALL_REJECTED"},
            ]
            return build_internal_xml(context, "blocked-menu-%s" % value, actions)

    # The number the caller dialled, kept on the channel by the menu branch.
    original_did = str(params.get("variable_sip_h_X-DID") or "").strip() or value
    forward_name = str(params.get("variable_forward_name") or "").strip()
    route = {"type": route_type, "value": value, "label": forward_name, "name": forward_name}
    if selected_skill:
        route["selected_skill"] = selected_skill
    synthetic_row = {
        "forward_call_actions": {"call_handling": {"business_hours": route}},
        "company_uuid": company_uuid,
        "db_name": db_name,
    }
    handed = dict(params)
    handed["Caller-Destination-Number"] = original_did
    handed["Hunt-Destination-Number"] = original_did
    log("info", "menu key transfer", context=context, route_type=route_type, value=value,
        did=original_did, company=company_uuid, selected_skill=selected_skill or "")
    xml = build_inbound_dialplan(handed, synthetic_row, domain, transfer=True)
    # The switch only accepts a dialplan for the context it asked about.
    return xml.replace('<context name="public">', '<context name="%s">' % context, 1)


_CALLBACK_CACHE = {}
_CALLBACK_CACHE_AT = {}
CALLBACK_CACHE_SECONDS = 60
CALLBACK_LOOKBACK_DAYS = 30


def _number_variants(value):
    digits = "".join(c for c in str(value or "") if c.isdigit())
    if not digits:
        return []
    out = {digits, "+" + digits}
    if len(digits) == 10:
        out.add("1" + digits); out.add("+1" + digits)
    if len(digits) == 11 and digits.startswith("1"):
        out.add(digits[1:]); out.add("+" + digits[1:])
    return sorted(out)


def campaign_callback_route(did, caller, did_row):
    """The campaign queue a caller should land in, when the dialled number is a
    campaign's caller ID and the caller is one of that campaign's leads. None
    otherwise, and None whenever anything is unreachable - a callback that
    cannot be recognised must still get the number's ordinary rule."""
    import time
    from queue_media import _queues_collection

    did_variants = _number_variants(did)
    caller_variants = _number_variants(caller)
    if not did_variants or not caller_variants:
        return None
    key = (did_variants[0], caller_variants[0])
    now = time.time()
    if key in _CALLBACK_CACHE and (now - _CALLBACK_CACHE_AT.get(key, 0)) < CALLBACK_CACHE_SECONDS:
        return _CALLBACK_CACHE[key]
    result = None
    try:
        from datetime import datetime, timedelta

        queues = _queues_collection()
        if queues is None:
            return None
        main_db = queues.database
        client = main_db.client
        company_uuid = str(did_row.get("company_uuid") or "")
        since = datetime.utcnow() - timedelta(days=CALLBACK_LOOKBACK_DAYS)
        query = {"callerId": {"$in": did_variants}, "updatedAt": {"$gte": since}}
        if company_uuid:
            query["company_uuid"] = company_uuid
        campaigns = list(main_db["campaigns"].find(
            query, {"name": 1, "campaignStatus": 1, "dialMethod": 1, "domain": 1, "company_uuid": 1}
        ).sort("updatedAt", -1).limit(10))
        if not campaigns:
            _CALLBACK_CACHE[key] = None; _CALLBACK_CACHE_AT[key] = now
            return None
        # A running campaign wins over a paused or finished one.
        campaigns.sort(key=lambda c: 0 if str(c.get("campaignStatus") or "").upper() == "PROCESSING" else 1)
        db_name = str(did_row.get("db_name") or "")
        if not db_name:
            dom = str(campaigns[0].get("domain") or "")
            db_name = domain_to_dbname(dom) if dom else ""
        if not db_name:
            return None
        tenant = client[db_name]
        ids = [c["_id"] for c in campaigns]
        lead = tenant["campaign_numbers"].find_one(
            {"campaignId": {"$in": ids}, "contactNumber": {"$in": caller_variants}},
            {"campaignId": 1, "contactId": 1, "contactName": 1, "contactNumber": 1},
            sort=[("updatedAt", -1)],
        )
        if not lead:
            _CALLBACK_CACHE[key] = None; _CALLBACK_CACHE_AT[key] = now
            return None
        campaign = next((c for c in campaigns if c["_id"] == lead.get("campaignId")), campaigns[0])
        queue = queues.find_one({"campaign_uuid": str(campaign["_id"])},
                                {"name": 1, "extension": 1, "company_uuid": 1, "domain": 1})
        if not queue:
            log("warn", "campaign callback recognised but the campaign has no queue",
                campaign=str(campaign["_id"]), caller=caller_variants[0], did=did_variants[0])
            _CALLBACK_CACHE[key] = None; _CALLBACK_CACHE_AT[key] = now
            return None
        result = {
            "campaign_uuid": str(campaign["_id"]),
            "campaign_name": str(campaign.get("name") or ""),
            "campaign_type": str(campaign.get("dialMethod") or ""),
            "campaign_number_uuid": str(lead["_id"]),
            "contact_uuid": str(lead.get("contactId") or ""),
            "contact_name": str(lead.get("contactName") or ""),
            "queue_uuid": str(queue["_id"]),
            "queue_name": str(queue.get("name") or ""),
            "queue_exten": str(queue.get("extension") or ""),
        }
    except Exception as e:
        log("warn", "campaign callback lookup failed: %s" % e, did=did_variants[0], caller=caller_variants[0])
        return None
    _CALLBACK_CACHE[key] = result; _CALLBACK_CACHE_AT[key] = now
    return result


# ---------------------------------------------------------------------------
# MCM_CAMPAIGN_RELEASE: a campaign holds a number only while it is running.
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
MONGODB_URI = os.environ.get("MONGODB_URI", "")
BLOCKED_CACHE_SECONDS = 60
_blocked_cache = {}
_blocked_time = {}
_mongo_client = None


def _mongo():
    """One lazy client for the whole process; None when Mongo is not configured."""
    global _mongo_client
    if _mongo_client is not None:
        return _mongo_client
    if not MONGODB_URI:
        return None
    try:
        import pymongo
        _mongo_client = pymongo.MongoClient(
            MONGODB_URI, serverSelectionTimeoutMS=1500, connectTimeoutMS=1500, socketTimeoutMS=1500)
    except Exception as exc:
        log("warn", "blocked-caller lookup unavailable", error=str(exc))
        _mongo_client = None
    return _mongo_client


# --- blocked-numbers patch (Directory > Blocked) ---
# The out-of-service signal every phone network uses: three rising tones
# (the "special information tone"). A caller who hears it stops trying, which
# a plain busy tone never achieves.
# Park pickup on an empty slot (15 Sep 2026). `valet_park <lot> <slot>` picks
# a call up when the slot holds one and PARKS the caller when it does not, so
# *71 with nothing parked used to leave the person listening to hold music
# with nobody coming. The router asks the switch first; the stock prompts
# below are what an empty slot hears. Replace them with a recorded
# "no call is parked on that slot" when one exists.
PARK_EMPTY_PROMPTS = ("ivr-im_sorry.wav", "ivr-no_calls_waiting_in_queue.wav")


def parse_valet_slots(xml, lot):
    """Slots holding a call in ONE lot, read from `valet_info` output. Both
    shapes the switch has printed are accepted:
    <extension name="71">uuid</extension> and <extension uuid="...">71</extension>.
    Other lots (other companies) are ignored."""
    slots = set()
    for m in re.finditer(r'<lot\b([^>]*)>([\s\S]*?)</lot>', xml or ""):
        name = re.search(r'name="([^"]*)"', m.group(1))
        if not name or name.group(1) != lot:
            continue
        for e in re.finditer(r'<extension\b([^>]*?)(?:/>|>([^<]*)</extension>)', m.group(2)):
            attrs, body = e.group(1), (e.group(2) or "").strip()
            named = re.search(r'name="([^"]*)"', attrs)
            slot = (named.group(1) if named else body).strip()
            if slot.isdigit():
                slots.add(slot)
    return slots


def park_slot_state(lot, slot, api=None):
    """'occupied', 'empty', or None when the switch could not be asked - the
    caller then gets today's behaviour and valet_park decides."""
    api = api or esl_api
    try:
        xml = api("valet_info %s" % lot)
    except Exception as exc:
        log("warn", "valet_info failed, letting the switch decide",
            lot=lot, slot=str(slot), error=str(exc))
        return None
    if not xml or "<lots" not in xml:
        return None
    return "occupied" if str(slot) in parse_valet_slots(xml, lot) else "empty"


SIT_TONE = "tone_stream://%(274,0,913.8);%(274,0,1370.6);%(380,0,1776.7);loops=2"

# What a switch shows for a caller who withheld their number. Any of these,
# or no digits at all, is "anonymous".
ANONYMOUS_CALLER_IDS = {"anonymous", "restricted", "unknown", "private", "unavailable", "withheld"}


def _caller_digits(caller):
    return "".join(c for c in str(caller or "") if c.isdigit())


def _caller_tail(digits):
    return digits[-9:] if len(digits) > 9 else digits


def caller_is_anonymous(caller):
    text = str(caller or "").strip().lower()
    return (not _caller_digits(caller)) or text in ANONYMOUS_CALLER_IDS


def blocked_number_entries(db_name, company_uuid, caller):
    """Every block-list entry that could stop this caller. [] when the list
    cannot be read - which must never refuse a call."""
    if not db_name or not company_uuid:
        return []
    try:
        client = _mongo()
        if client is None:
            return []
        digits = _caller_digits(caller)
        ors = [{"kind": "prefix"}, {"kind": "anonymous"}]
        if digits:
            ors.append({"digits": {"$in": _number_variants(caller)}})
            ors.append({"tail": _caller_tail(digits)})
        cursor = client[db_name]["blocked_numbers"].find(
            {"companyId": str(company_uuid), "$or": ors},
            {"_id": 1, "kind": 1, "digits": 1, "tail": 1, "scope": 1, "treatment": 1,
             "line": 1, "user_uuid": 1, "did_digits": 1, "number": 1},
        ).limit(500)
        return list(cursor)
    except Exception as exc:
        log("warn", "block list unreadable", error=str(exc), caller=caller)
        return []


def block_entry_matches(entry, caller, did_user_uuid=None, dest=None):
    """Whether one block-list entry stops this caller ringing this number."""
    scope = str(entry.get("scope") or "both")
    if scope not in ("calls", "both"):
        return False
    line = str(entry.get("line") or "company")
    if line == "personal":
        if not did_user_uuid or str(entry.get("user_uuid") or "") != str(did_user_uuid):
            return False
    # shared-line blocks: keyed on the dialled number
    if line == "shared":
        dest_forms = set(_number_variants(dest)) if dest else set()
        lines = set(str(x) for x in (entry.get("did_digits") or []))
        if not dest_forms or not (dest_forms & lines):
            return False
    kind = str(entry.get("kind") or "number")
    digits = _caller_digits(caller)
    entry_digits = str(entry.get("digits") or "")
    if kind == "anonymous":
        return caller_is_anonymous(caller)
    if not digits:
        return False
    if kind == "prefix":
        return bool(entry_digits) and any(v.startswith(entry_digits) for v in _number_variants(caller))
    if entry_digits in _number_variants(caller):
        return True
    tail = _caller_tail(digits)
    return bool(tail) and str(entry.get("tail") or "") == tail


def _contact_is_blocked(db_name, company_uuid, caller):
    """The older rule: the caller is saved as a Blocked contact."""
    variants = _number_variants(caller)
    if not variants:
        return False
    try:
        client = _mongo()
        if client is None:
            return False
        hit = client[db_name]["contacts"].find_one(
            {
                "companyId": str(company_uuid),
                "$and": [
                    {"$or": [{"tag": "BLOCK"}, {"is_blocked": True}]},
                    {"$or": [
                        {"contact.phone": {"$in": variants}},
                        {"contact.phones.number": {"$in": variants}},
                    ]},
                ],
            },
            {"_id": 1},
        )
        return hit is not None
    except Exception as exc:
        log("warn", "blocked-caller lookup failed", error=str(exc), caller=caller)
        return False


def _count_block_hit(db_name, entry_id):
    """hits + 1 and last_hit_at = now on the entry, off the call path."""
    def run():
        try:
            client = _mongo()
            if client is None:
                return
            client[db_name]["blocked_numbers"].update_one(
                {"_id": entry_id},
                {"$inc": {"hits": 1}, "$set": {"last_hit_at": datetime.datetime.utcnow()}})
        except Exception as exc:
            log("warn", "block hit not counted", error=str(exc))
    try:
        threading.Thread(target=run, daemon=True).start()
    except Exception:
        run()


def blocked_caller_rule(db_name, company_uuid, caller, did_user_uuid=None, dest=None):
    """The block that stops this caller reaching this number, or None.

    {"treatment": reject|voicemail|spam, "kind": number|prefix|anonymous|contact,
     "id": <entry id or None>}. Cached for BLOCKED_CACHE_SECONDS per caller
    and number owner; a hit is counted on every call, cached or not."""
    if not db_name or not company_uuid:
        return None
    key = (db_name, company_uuid, str(caller or "").strip().lower(), str(did_user_uuid or ""), _caller_digits(dest))
    now = time.time()
    if key in _blocked_cache and (now - _blocked_time.get(key, 0)) < BLOCKED_CACHE_SECONDS:
        rule = _blocked_cache[key]
    else:
        rule = None
        for entry in blocked_number_entries(db_name, company_uuid, caller):
            if block_entry_matches(entry, caller, did_user_uuid, dest):
                rule = {
                    "treatment": str(entry.get("treatment") or "reject"),
                    "kind": str(entry.get("kind") or "number"),
                    "id": entry.get("_id"),
                }
                break
        if rule is None and _contact_is_blocked(db_name, company_uuid, caller):
            rule = {"treatment": "reject", "kind": "contact", "id": None}
        _blocked_cache[key] = rule
        _blocked_time[key] = now
    if rule and rule.get("id") is not None:
        _count_block_hit(db_name, rule["id"])
    return rule


def caller_is_blocked(db_name, company_uuid, caller):
    """Kept for older callers: True when anything blocks this caller."""
    return blocked_caller_rule(db_name, company_uuid, caller) is not None


_user_ext_cache = {}
_user_ext_time = {}


def user_extension(user_uuid):
    """The extension of a person, by uuid, or None."""
    uuid = str(user_uuid or "").strip()
    if not uuid:
        return None
    now = time.time()
    if uuid in _user_ext_cache and (now - _user_ext_time.get(uuid, 0)) < BLOCKED_CACHE_SECONDS:
        return _user_ext_cache[uuid]
    ext = None
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT extension FROM users WHERE uuid = %s LIMIT 1", (uuid,))
            row = cur.fetchone() or {}
        ext = str(row.get("extension") or "").strip() or None
    except Exception as exc:
        log("warn", "extension lookup failed", user=uuid, error=str(exc))
    _user_ext_cache[uuid] = ext
    _user_ext_time[uuid] = now
    return ext


def blocked_caller_actions(rule=None, company_uuid=None, domain=None, route_type=None,
                           route_value=None, did_row=None):
    """What a blocked caller gets.

    reject (and anything unknown): the out-of-service tones, then 603.
    voicemail / spam: the mailbox of the person the number rings - its
    EXTENSION route, else its owner - with `call_blocked` on the channel so
    the record says why. No mailbox means reject."""
    rule = rule or {}
    treatment = str(rule.get("treatment") or "reject")
    kind = str(rule.get("kind") or "contact")
    if treatment in ("voicemail", "spam"):
        ext = None
        if str(route_type or "") == "EXTENSION" and route_value:
            ext = str(route_value)
        if not ext and did_row:
            ext = user_extension(did_row.get("user_uuid"))
        if ext and company_uuid:
            return [
                {"application": "set", "data": "call_blocked=%s-%s" % (treatment, kind)},
                {"application": "set", "data": "sip_h_X-Domain=%s" % (domain or "")},
                {"application": "set", "data": "company_uuid=%s" % company_uuid},
            ] + person_after_ring_actions(_own_voicemail(ext), ext, domain, company_uuid)
        log("info", "blocked caller: no mailbox to send to, rejecting", treatment=treatment)
    return [
        {"application": "set", "data": "call_blocked=reject-%s" % kind},
        {"application": "pre_answer", "data": ""},
        {"application": "playback", "data": SIT_TONE},
        {"application": "respond", "data": "603 Decline"},
        {"application": "hangup", "data": "CALL_REJECTED"},
    ]


def geographic_route(forward_actions, caller_number):
    """A caller whose number matches a configured prefix is routed to that
    prefix's target instead of the number's normal route. Rules live on the
    number's forward_call_actions as `geo_routes`:
        [{"prefix": "1415", "type": "QUEUE", "value": "<uuid>"}, ...]
    The LONGEST matching prefix wins; digits only on both sides. Returns
    {"type", "value"} or None. Never raises: bad data means no match and the
    call routes as today."""
    try:
        rules = forward_actions.get("geo_routes") if isinstance(forward_actions, dict) else None
        if not isinstance(rules, list) or not rules:
            return None
        digits = "".join(ch for ch in str(caller_number or "") if ch.isdigit())
        if not digits:
            return None
        best, best_len = None, -1
        for rule in rules:
            if not isinstance(rule, dict):
                continue
            prefix = "".join(ch for ch in str(rule.get("prefix") or "") if ch.isdigit())
            rtype = str(rule.get("type") or "").strip().upper()
            rvalue = str(rule.get("value") or "").strip()
            if not prefix or not rtype or not rvalue:
                continue
            if digits.startswith(prefix) and len(prefix) > best_len:
                best, best_len = {"type": rtype, "value": rvalue}, len(prefix)
        return best
    except Exception:
        return None


_c13_cache = {}
_c13_cache_time = {}


def c13_group_options(db_name, group_uuid):
    """A group's own hours and its two configurations, or ({}, None).

    Read straight off `ring_groups.forward_call_actions` rather than through
    department_record, because that function deliberately returns only the four
    fields the ring itself needs and adding to it would change what every other
    caller sees."""
    if not db_name or not group_uuid:
        return {}, None
    key = ("group", str(db_name), str(group_uuid))
    now = time.time()
    if key in _c13_cache and (now - _c13_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _c13_cache[key]
    value = ({}, None)
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT forward_call_actions FROM `%s`.ring_groups WHERE uuid = %%s LIMIT 1"
                        % db_name, (group_uuid,))
            row = cur.fetchone() or {}
        settings = _as_object(row.get("forward_call_actions"))
        value = (_as_object(settings.get("operational_hours")),
                 read_routing_options(settings.get("routing_options")))
    except Exception as e:
        log("error", "group routing options lookup failed, routing as today: %s" % e,
            group=group_uuid)
        value = ({}, None)
    _c13_cache[key] = value
    _c13_cache_time[key] = now
    return value


def c13_queue_options(queue_id):
    """A queue's own hours and its two configurations, or ({}, None).

    queue_record() selects a fixed projection that does not include
    routing_options, so this reads the one extra field itself."""
    key = ("queue", str(queue_id or ""))
    if not queue_id:
        return {}, None
    now = time.time()
    if key in _c13_cache and (now - _c13_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _c13_cache[key]
    value = ({}, None)
    try:
        from queue_media import _queues_collection
        from bson import ObjectId
        collection = _queues_collection()
        if collection is None:
            return {}, None
        record = collection.find_one(
            {"_id": ObjectId(str(queue_id))},
            {"settings.operational_hours": 1, "settings.routing_options": 1}) or {}
        settings = _as_object(record.get("settings"))
        value = (_as_object(settings.get("operational_hours")),
                 read_routing_options(settings.get("routing_options")))
    except Exception as e:
        log("error", "queue routing options lookup failed, routing as today: %s" % e,
            queue=queue_id)
        value = ({}, None)
    _c13_cache[key] = value
    _c13_cache_time[key] = now
    return value


_c13_tz_cache = {}
_c13_tz_time = {}


def c13_site_timezone(site_uuid):
    """The IANA zone on the location record, or "".

    Its own reader rather than a call into the C4 patch, so this patch does not
    depend on another patch's private function name. A failure is cached like a
    success, so an unhealthy database is not re-dialled on every inbound call."""
    site_uuid = str(site_uuid or "").strip()
    if not site_uuid:
        return ""
    now = time.time()
    if site_uuid in _c13_tz_cache and (now - _c13_tz_time.get(site_uuid, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _c13_tz_cache[site_uuid]
    zone = ""
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT timezone FROM sites WHERE uuid = %s AND deleted_at IS NULL LIMIT 1",
                        (site_uuid,))
            row = cur.fetchone() or {}
        zone = str(row.get("timezone") or "").strip()
    except Exception as e:
        log("error", "office clock lookup failed, treating as unknown: %s" % e, site=site_uuid)
        zone = ""
    _c13_tz_cache[site_uuid] = zone
    _c13_tz_time[site_uuid] = now
    return zone


def c13_timezone(hours, site_uuid=None, company_uuid=None, db_name=None):
    """The clock this object is judged on, and where it came from.

    Order: the object's own hours, then its office's `sites.timezone`, then the
    company's hours, then the server.

    This exists because an OFFICE row cannot carry a clock. The office policy
    contract in default-api refuses a `regional` key on purpose - the location
    record owns the timezone - so reading only `regional.timezone.value` and
    falling back to UTC judged every office holiday in UTC. 104 of the 111 live
    offices are Asia/Kolkata, so each of their holidays began and ended five and
    a half hours late: calls answered as a normal working day between 18:30 and
    24:00 UTC on the eve of every holiday."""
    settings = _as_object(hours)
    own = str(_as_object(_as_object(settings.get("regional")).get("timezone")).get("value") or "").strip()
    if own:
        return own, "object"
    zone = c13_site_timezone(site_uuid)
    if zone:
        return zone, "office"
    try:
        company = _as_object(company_operational_hours(db_name)) if db_name else {}
    except Exception:
        company = {}
    zone = str(_as_object(_as_object(company.get("regional")).get("timezone")).get("value") or "").strip()
    if zone:
        return zone, "company"
    return "", "server"


def c13_with_clock(hours, tz_name):
    """The same hours, carrying a clock, so the weekly timetable is judged on it
    too and not only the holiday list. An office schedule with no clock answers
    UNKNOWN for ever, and UNKNOWN never diverts a call."""
    settings = _as_object(hours)
    name = str(tz_name or "").strip()
    if not name or not settings:
        return settings
    if str(_as_object(_as_object(settings.get("regional")).get("timezone")).get("value") or "").strip():
        return settings
    merged = dict(settings)
    merged["regional"] = {"timezone": {"value": name, "label": name}}
    return merged


def c13_holiday_today(hours, tz_name=""):
    """The holiday covering today on the clock it is given, or None."""
    settings = _as_object(hours)
    name = str(tz_name or "").strip()
    if not name:
        name = str(_as_object(_as_object(settings.get("regional")).get("timezone")).get("value") or "").strip()
    tz = None
    if name and ZoneInfo is not None:
        try:
            tz = ZoneInfo(name)
        except Exception:
            tz = None
    today = datetime.datetime.now(datetime.timezone.utc).astimezone(
        tz or datetime.timezone.utc).date()
    exact, yearly, _hours_by_day = _holiday_dates(settings.get("holidays"))
    if today in exact or (today.month, today.day) in yearly:
        return {"date": today.isoformat()}
    return None


def c13_sites_default_column():
    """Which column on `sites` marks the company's default office, or "".

    Read from information_schema rather than assumed, because the column that
    carries this flag is being introduced by another lane. A column that is not
    there yet means "no default office", not an error."""
    key = ("sites-default-column",)
    now = time.time()
    if key in _c13_cache and (now - _c13_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _c13_cache[key]
    column = ""
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT column_name FROM information_schema.columns
                 WHERE table_schema = DATABASE() AND table_name = 'sites'
                   AND column_name IN ('is_default_office', 'default_office', 'is_default')
                 ORDER BY FIELD(column_name, 'is_default_office', 'default_office', 'is_default')
                 LIMIT 1
            """)
            row = cur.fetchone() or {}
        column = str(row.get("column_name") or row.get("COLUMN_NAME") or "").strip()
    except Exception as e:
        log("error", "default-office column lookup failed, treating as absent: %s" % e)
        column = ""
    _c13_cache[key] = column
    _c13_cache_time[key] = now
    return column


def c13_default_site(company_uuid):
    """The company's default office, or "". Empty whenever anything is unclear."""
    if not company_uuid:
        return ""
    column = c13_sites_default_column()
    if not column:
        return ""
    key = ("default-site", str(company_uuid), column)
    now = time.time()
    if key in _c13_cache and (now - _c13_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _c13_cache[key]
    site = ""
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute(
                "SELECT uuid FROM sites WHERE company_uuid = %%s AND deleted_at IS NULL "
                "AND `%s` IN ('1', 1, 'true', 'TRUE', 'yes', 'YES') LIMIT 1" % column,
                (company_uuid,))
            row = cur.fetchone() or {}
        site = str(row.get("uuid") or "").strip()
    except Exception as e:
        log("error", "default office lookup failed, treating as none: %s" % e, company=company_uuid)
        site = ""
    _c13_cache[key] = site
    _c13_cache_time[key] = now
    return site


def c13_office_options(db_name, company_uuid, site_uuid, extension=None):
    """One office's hours and its two configurations, or ({}, None)."""
    office = site_policy_section(company_uuid, site_uuid, "operational_hours")
    options = read_routing_options(_as_object(office).get("routing_options")) if office else None
    if options is None:
        return {}, None
    hours = effective_operational_hours(db_name, company_uuid, site_uuid, extension=extension)
    if isinstance(hours, tuple):
        hours = hours[0]
    return hours, options


def c13_unowned_office(db_name, company_uuid, site_uuid, dest):
    """For a number with no destination: its office, then the company's default
    office, then nothing at all.

    A number whose owner was removed keeps everything except the one slot that
    named them, and today both that and a missing record end at the same
    recorded "cannot be completed as dialed". The main line IS the office's
    routing configuration, so the office is the right place to land instead.
    Nothing configured anywhere leaves the call exactly as it is today."""
    hours, options = c13_office_options(db_name, company_uuid, site_uuid)
    if options:
        log("info", "unowned-number fallback", did=dest, resolved="office:%s" % (site_uuid or ""))
        return "office", (site_uuid or ""), hours, options
    fallback_site = c13_default_site(company_uuid)
    if fallback_site and fallback_site != site_uuid:
        hours, options = c13_office_options(db_name, company_uuid, fallback_site)
        if options:
            log("info", "unowned-number fallback", did=dest,
                resolved="default-office:%s" % fallback_site)
            return "office", fallback_site, hours, options
    log("info", "unowned-number fallback", did=dest, resolved="none")
    return "office", (site_uuid or ""), {}, None


def c13_object_for(db_name, company_uuid, route_type, route_value, site_uuid, extension,
                   dest=""):
    """Which object owns this call, and what it has saved.

    Returns (object_type, object_id, hours, options). options is None whenever
    the object has no routing_options, and the caller then leaves the call
    exactly as it is."""
    if route_type == "DEPARTMENT":
        hours, options = c13_group_options(db_name, route_value)
        return "department", route_value, hours, options
    if route_type == "QUEUE":
        hours, options = c13_queue_options(route_value)
        return "contact_centre", route_value, hours, options
    if not str(route_type or "").strip():
        return c13_unowned_office(db_name, company_uuid, site_uuid, dest)
    hours, options = c13_office_options(db_name, company_uuid, site_uuid, extension=extension)
    return "office", (site_uuid or ""), hours, options


def c13_reroute(config, own_extension):
    """Where a configuration sends the caller: (type, value, members, strategy).

    members is non-empty only for the OPERATORS branch. A configuration whose
    first action produces nothing falls to its fallback, and a configuration
    with no fallback at all falls to this object's own mailbox - never to
    silence."""
    if not isinstance(config, dict):
        return None
    fallback = config.get("fallback")
    if config.get("first_action") == "MENU":
        menu = config.get("menu")
        if menu:
            return (menu["type"], menu["value"], [], "")
    else:
        members = [m for m in (config.get("operators") or []) if str(m).strip()]
        if len(members) == 1:
            return ("EXTENSION", members[0], [], "")
        if members:
            return ("OPERATORS", ",".join(members), members,
                    str(config.get("ring_strategy") or "ring_all"))
    if fallback:
        return (fallback["type"], fallback["value"], [], "")
    own = str(own_extension or "").strip()
    return ("VOICEMAIL", own, [], "") if own else None


def build_inbound_dialplan(params, did_row, domain, transfer=False):
    dest = params.get("Caller-Destination-Number", params.get("Hunt-Destination-Number", ""))
    # Campaign callbacks: a lead calling the campaign's number back is sent to
    # the campaign's queue, tagged with the lead, instead of the number's rule.
    campaign_callback_headers = []
    callback = None if transfer else campaign_callback_route(
        dest, params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or "", did_row)
    if callback:
        from urllib.parse import quote
        campaign_callback_headers = [
            {"application": "set", "data": "sip_h_X-CampaignCallback=1"},
            {"application": "set", "data": "sip_h_X-CampaignUuid=%s" % callback["campaign_uuid"]},
            {"application": "set", "data": "sip_h_X-CampaignName=%s" % quote(callback["campaign_name"])},
            {"application": "set", "data": "sip_h_X-CampaignType=%s" % callback["campaign_type"]},
            {"application": "set", "data": "sip_h_X-CampaignNumberUuid=%s" % callback["campaign_number_uuid"]},
            {"application": "set", "data": "sip_h_X-ContactUuid=%s" % callback["contact_uuid"]},
            {"application": "set", "data": "sip_h_X-ContactName=%s" % quote(callback["contact_name"])},
            {"application": "set", "data": "sip_h_X-ContactType=LEAD"},
        ]
        forward_actions = {"call_handling": {"business_hours": {
            "type": "QUEUE", "value": callback["queue_uuid"],
            "name": callback["queue_name"], "extension": callback["queue_exten"]}}}
        log("info", "campaign callback", did=dest, campaign=callback["campaign_uuid"],
            campaign_name=callback["campaign_name"], lead=callback["campaign_number_uuid"],
            queue=callback["queue_uuid"])
    else:
        forward_actions = did_row.get("forward_call_actions")
    if isinstance(forward_actions, str):
        try:
            forward_actions = json.loads(forward_actions)
        except Exception:
            forward_actions = {}

    if not forward_actions:
        log("warn", "no forward_call_actions for DID", did=dest)
        # MCM_C13_ROUTING_OPTIONS: a number whose record is missing entirely
        # returned here, before anything else was considered, and the caller
        # heard "cannot be completed as dialed". Give the office that owns the
        # number its chance first. An office with nothing configured returns the
        # same NOT_FOUND it always did, byte for byte.
        _c13_own, _c13_id, _c13_hrs, _c13_opts = c13_unowned_office(
            did_row.get("db_name", ""), did_row.get("company_uuid", ""),
            did_row.get("site_uuid"), dest)
        if not _c13_opts:
            return NOT_FOUND_TPL
        forward_actions = {"call_handling": {"business_hours": {"type": "", "value": ""}}}

    call_handling = forward_actions.get("call_handling", {})
    biz_hours = call_handling.get("business_hours", {})
    # MCM_CAMPAIGN_RELEASE: a campaign holds this number only while it is running.
    # A number no campaign has taken returns from here untouched, having read
    # one dictionary key and nothing else.
    biz_hours = campaign_routing_in_force(biz_hours, dest)
    route_type = biz_hours.get("type", "")
    route_value = biz_hours.get("value", "")

    company_uuid = did_row.get("company_uuid", "")
    db_name = did_row.get("db_name", "")

    if not domain:
        if db_name and db_name.startswith(DATABASE_PREFIX):
            domain_part = db_name[len(DATABASE_PREFIX):]
            domain = f"{domain_part}.{BASE_DOMAIN}"

    log("info", "inbound call", did=dest, route_type=route_type, route_value=route_value, domain=domain)

    # A caller saved as Blocked in the contact book never reaches the rule.
    if not transfer:
        caller_number = params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or ""
        block_rule = blocked_caller_rule(db_name, company_uuid, caller_number, did_row.get("user_uuid"), dest)
        if block_rule:
            log("info", "blocked caller", did=dest, caller=caller_number, company=company_uuid,
                treatment=block_rule.get("treatment"), kind=block_rule.get("kind"))
            return build_internal_xml(
                params.get("Caller-Context", "public"), "blocked-caller",
                blocked_caller_actions(block_rule, company_uuid, domain, route_type, route_value, did_row))

    # Geographic routing: a caller whose number matches a configured prefix on
    # this number is sent to that prefix's target, overriding the normal route.
    # Fail-safe: no match or any error leaves the route as it is set above.
    if not transfer:
        try:
            geo = geographic_route(forward_actions, params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or "")
            if geo:
                log("info", "geographic route matched", did=dest,
                    to_type=geo["type"], to_value=geo["value"])
                route_type, route_value = geo["type"], geo["value"]
        except Exception as e:
            log("error", "geographic route check failed, routing as today: %s" % e, did=dest)

    # How many calls this customer may have up at once: one channel per number
    # they have bought, plus one, so a single-number customer is not engaged to
    # their second caller of the day.
    #
    # The carrier cannot enforce this. DIDWW caps per number and per account and
    # has no idea our customers exist - every number we buy sits under one
    # account - so "these ten numbers share eleven channels" has to be counted
    # here, where the company that owns the dialled number is already known.
    #
    # Empty whenever the allowance cannot be worked out, which leaves the call
    # unlimited. A limit nobody can calculate must never become a limit of zero:
    # that would silently reject every call to that customer.
    channel_guard = [] if transfer else limit_actions(company_uuid, company_licence_count(company_uuid))
    if channel_guard:
        log("info", "channel limit applied", did=dest, company=company_uuid,
            limit=channel_guard[0]["data"].split()[3])

    # Outside opening hours, a number pointed at a desk phone goes to that
    # extension'''s voicemail rather than ringing an empty office. Only
    # EXTENSION is diverted: there is no stored closed-hours target for an IVR
    # or a queue, and inventing one would be guessing.
    #
    # Only a definite "closed" diverts. "unknown" - no hours set, an
    # unresolvable timezone, unparseable times - behaves exactly as before.
    #
    # Resolve company -> office -> user once. An extension uses the office on
    # its central user row; non-person routes use the office assigned to the DID.
    # The number's own schedule remains an independent, more specific route rule.
    policy_extension = str(route_value or "").strip() if route_type == "EXTENSION" else None
    policy_user = user_policy_record(company_uuid, extension=policy_extension) if policy_extension else None
    policy_site = ((policy_user or {}).get("site_uuid") if policy_extension else did_row.get("site_uuid"))
    policy_closed_sources = []
    try:
        # MCM_C4_OFFICE_HOURS: the legacy decision is computed first and stays
        # the answer for every office that has saved no policy row - which is
        # all 98 of them on 181 today - so this change is invisible until an
        # admin turns an office rule on.
        company_closed = business_hours_state(company_operational_hours(db_name)) == OPERATIONAL_HOURS_CLOSED
        site_closed = business_hours_state(
            site_operational_hours(db_name, did_row.get("site_uuid"))) == OPERATIONAL_HOURS_CLOSED
        policy_closed = company_closed or site_closed
        policy_closed_sources = [name for name, shut in (
            ("company", company_closed), ("location", site_closed)) if shut]
        # Resolve company -> office -> user on EVERY call, so the office level
        # is read and the decision is logged rather than skipped in silence.
        policy_hours, policy_source = effective_operational_hours(
            db_name, company_uuid, policy_site, extension=policy_extension,
            with_source=True)
        # Most specific wins, but only for the level this gate was holding shut.
        # A person's own hours already divert further down, in person_call_plan,
        # and taking them here as well would beat their own closed-hours answer
        # with the number's.
        if policy_source == "office":
            office_state = business_hours_state(policy_hours)
            if office_state != OPERATIONAL_HOURS_UNKNOWN:
                policy_closed = office_state == OPERATIONAL_HOURS_CLOSED
                policy_closed_sources = ["office"] if policy_closed else []
        log("info", "routing-config resolved", object="office:%s" % (policy_site or ""),
            state=("closed" if policy_closed else "open"),
            reason=("hours" if policy_source == "office" else "legacy"),
            did=dest, source=policy_source)
    except Exception as e:
        log("error", "resolved opening hours could not be judged, treating as open: %s" % e, did=dest)
        policy_closed = False
    # MCM_C13_ROUTING_OPTIONS: the object the NUMBER points at, before any
    # closed-hours rule below rewrites it. Its own two configurations, if it has
    # them, are judged against that object and not against wherever the legacy
    # rules happened to send the caller.
    c13_route_type, c13_route_value = route_type, route_value
    number_hours = number_operational_hours(forward_actions)
    try:
        number_closed = business_hours_state(number_hours) == OPERATIONAL_HOURS_CLOSED
    except Exception as e:
        log("error", "number hours could not be judged, treating as open: %s" % e, did=dest)
        number_closed = False
    if (policy_closed or number_closed) and not transfer and not campaign_callback_headers:
        log("info", "outside opening hours", did=dest,
            closed_by=" and ".join(policy_closed_sources + (["number"] if number_closed else [])))

        # Where to send the caller, most specific first: the destination set on
        # the number's own hours screen, then the closed-hours block of the
        # number's call handling, then (below) voicemail for a number that
        # rings a person.
        number_route = closed_hour_action_route(number_hours)
        if number_route:
            closed_block = number_route
            closed_source = "number hours"
        else:
            closed_block = _as_object(call_handling.get("closed_hours"))
            closed_source = "call handling"
        closed_type = str(closed_block.get("type") or "").strip().upper()
        closed_value = closed_block.get("value") or ""

        if closed_type and closed_value:
            log("info", "outside opening hours, using the closed-hours destination",
                did=dest, closed_type=closed_type, source=closed_source)
            route_type = closed_type
            route_value = closed_value
            # The QUEUE branch reads the queue's display name off this block, so
            # it has to follow the route. Left pointing at the open-hours block,
            # an after-hours caller would land in a queue named for the daytime
            # one.
            biz_hours = closed_block

        elif route_type == "EXTENSION":
            # Nothing configured, and the number rings a person. Their voicemail
            # beats ringing an empty desk.
            log("info", "outside opening hours, no destination set, using voicemail",
                did=dest, extension=route_value)
            route_type = "VOICEMAIL"

        else:
            # A menu or a queue with no closed-hours destination. Nothing to
            # infer, so it rings through as it does today - said out loud rather
            # than failing quietly.
            log("info", "outside opening hours but no closed-hours destination for this route type",
                did=dest, route_type=route_type)

    # A queue may keep different hours from the company that owns it - support
    # open late while the office is dark. Its own hours were read by nothing at
    # all until now.
    #
    # Only a queue that is shut AND has an enabled answer of its own is diverted.
    # A shut queue with nothing configured rings on exactly as it does today,
    # because inventing a destination for it would be guessing, and a guess sends
    # the caller into silence.
    # MCM_C14_SWITCH_POLICY_PARITY: the AI branch used to sit here and now sits below
    # C13's open/closed decision, so an AI-routed number is gated by business
    # hours like the other five route types. Nothing else about it changed.

    # MCM_C13_ROUTING_OPTIONS: open and closed are two configurations and the
    # hours pick one. This sits above every terminal branch, so all five route
    # types a number can carry are governed by one rule instead of five copies
    # of it. An object with no routing_options leaves everything below untouched
    # and generates byte-identical XML.
    c13_members, c13_strategy = [], ""
    if not transfer and not campaign_callback_headers:
        try:
            c13_type, c13_id, c13_hours, c13_options = c13_object_for(
                db_name, company_uuid, c13_route_type, c13_route_value,
                did_row.get("site_uuid"),
                c13_route_value if c13_route_type == "EXTENSION" else None,
                dest=dest)
            if c13_options:
                # The object's own clock, resolved in order and said out loud.
                # Without this an office holiday is judged in UTC, because an
                # office row is forbidden from carrying a `regional` key.
                c13_tz, c13_tz_from = c13_timezone(
                    c13_hours, did_row.get("site_uuid"), company_uuid, db_name)
                c13_hours = c13_with_clock(c13_hours, c13_tz)
                log("info", "routing-config clock", object="%s:%s" % (c13_type, c13_id),
                    timezone=(c13_tz or "UTC"), source=c13_tz_from, did=dest)
                state, reason, config, _fields = resolve_routing(
                    c13_type, c13_id, c13_hours, c13_options,
                    lambda hours: ("closed"
                                   if business_hours_state(hours) == OPERATIONAL_HOURS_CLOSED
                                   else "open"),
                    holiday_of=lambda hours: c13_holiday_today(hours, c13_tz))
                log("info", "routing-config resolved", object="%s:%s" % (c13_type, c13_id),
                    state=state, reason=reason, did=dest, configured=config is not None)
                own_mailbox = (c13_route_value if c13_route_type == "EXTENSION"
                               else str(biz_hours.get("extension") or ""))
                picked = c13_reroute(config, own_mailbox)
                if picked:
                    route_type, route_value, c13_members, c13_strategy = picked
                    log("info", "routing-config destination", object="%s:%s" % (c13_type, c13_id),
                        state=state, to_type=route_type, to_value=route_value, did=dest)
        except Exception as e:
            log("error", "routing configuration could not be judged, routing as today: %s" % e,
                did=dest)
            c13_members, c13_strategy = [], ""

    # ─────────────────────────────────────────────────────────────────────────────
    # Captain AI voice routing — add inside build_inbound_dialplan(), ALONGSIDE the
    # other terminal route_type handlers (where `context` is already in scope, e.g.
    # right before the main `if route_type == "QUEUE":` dispatch). An AI-flagged DID
    # sends the caller to the Captain voice agent over LiveKit Cloud SIP.
    #
    # How it fits what already exists:
    #  • enable-ai-routing (default-api) writes forward_call_actions =
    #    {"call_handling":{"business_hours":{"type":"AI","value":"<assistant>"}}}
    #  • we dial the LiveKit SIP host the same way carriers are dialled here —
    #    directly on the external-carrier profile by host — so NO gateway/rescan.
    #  • the called DID is the SIP To user; the LiveKit inbound trunk (allowed from
    #    104.194.8.181) opens a room and dispatches the `captain-voice` agent, which
    #    resolves the assistant FROM that number via captain-api. No X- headers needed.
    #
    # Placing it after the blocked-caller / hours guards means a blocked caller and
    # closed-hours still apply first (recommended). Placing it right after
    # route_type/route_value is read makes AI unconditional. Pick deliberately.
    if route_type == "AI":
        livekit_sip_host = os.environ.get("CAPTAIN_AI_SIP_URL", "").strip() or "mcm-unified-ucaas-e5gjzymw.sip.livekit.cloud"
        did_user = re.sub(r'^\+', '', str(dest))
        caller_user = re.sub(r"\D", "", str(params.get("Caller-Caller-ID-Number") or "")) or did_user
        if livekit_sip_host.startswith(("127.", "localhost", SERVER_IP)):
            # Self-hosted LiveKit SIP on this box: dial it directly, like 254.
            ai_bridge = ("{leg_timeout=45,absolute_codec_string='PCMU,PCMA',sip_from_uri=sip:%s@%s}"
                         "sofia/internal/%s@%s" % (caller_user, SERVER_IP, did_user, livekit_sip_host))
        else:
            ai_bridge = ("{sip_h_X-Outbound=Y,absolute_codec_string='PCMU,PCMA',rtcp_mux=false,"
                         "sip_route_uri=sip:127.0.0.1:5060,sip_from_uri=sip:%s@%s}"
                         "sofia/external-carrier/%s@%s" % (caller_user, SERVER_IP, did_user, livekit_sip_host))
        actions = [
            {"application": "set",    "data": "hangup_after_bridge=true"},
            {"application": "set",    "data": "continue_on_fail=false"},
            # carry the FreeSWITCH channel uuid so a transcript/session can correlate
            {"application": "set",    "data": "sip_h_X-AiSessionId=${uuid}"},
            {"application": "answer", "data": ""},
            {"application": "bridge", "data": ai_bridge},
        ]
        log("info", "captain AI voice route", did=dest, company=company_uuid)
        return build_internal_xml("public", "captain-ai-%s" % did_user, actions)
    # ─────────────────────────────────────────────────────────────────────────────

    if route_type == "QUEUE":
        queue_closed_type, queue_closed_value = queue_closed_route(
            route_value,
            lambda hours: business_hours_state(hours) == OPERATIONAL_HOURS_CLOSED,
            log=log,
        )
        if queue_closed_type and queue_closed_value:
            log("info", "the queue itself is closed, using its own destination",
                did=dest, queue=route_value, closed_type=queue_closed_type)
            route_type, route_value = queue_closed_type, queue_closed_value

    # A menu may keep its own hours in just the same way - "after six, go to
    # voicemail" while the company itself is still open - and, like the queue's,
    # they were read by nothing. Same rule: only a menu that is shut AND has an
    # enabled destination is diverted. A shut menu with nothing configured runs
    # exactly as it does today. Every route-type branch sits below this point,
    # so wherever the menu points - a person, voicemail, a queue, an outside
    # number - the reroute reaches it.
    if route_type == "IVR":
        try:
            menu_hours = ivr_operational_hours(db_name, route_value)
            if business_hours_state(menu_hours) == OPERATIONAL_HOURS_CLOSED:
                menu_route = closed_hour_action_route(menu_hours)
                if menu_route:
                    log("info", "the menu itself is closed, using its own destination",
                        did=dest, ivr=route_value, closed_type=menu_route["type"])
                    route_type, route_value = menu_route["type"], menu_route["value"]
                    biz_hours = menu_route
                else:
                    log("info", "the menu itself is closed but has no closed-hours destination, running the menu",
                        did=dest, ivr=route_value)
        except Exception as e:
            log("error", "menu hours could not be judged, running the menu: %s" % e,
                did=dest, ivr=route_value)

    # person_rules: a call that has come through every company, number, queue
    # and menu check and is about to ring one person is the ONE place that
    # person's own rules apply (decided 3 Sep 2026: direct calls only, never
    # queue calls). Forward-all, do-not-disturb and the person's own closed
    # hours reroute the call into the branch chain below, once, for the
    # extension originally dialled; the ring time and the after-ring
    # destination shape the EXTENSION branch itself. Anything unreadable, and
    # any exception, leaves the call exactly as it is today.
    ring_seconds = None
    after_ring = []
    person_bridge, person_bridge_ext = None, None
    if route_type == "EXTENSION":
        try:
            own_ext = str(route_value or "").strip()
            plan = person_call_plan(person_record(company_uuid, own_ext), own_ext,
                                    company_ring_seconds(db_name, company_uuid),
                                    caller=("" if transfer else (params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or "")),
                                    domain=domain)
            if plan["reroute"]:
                log("info", "person rule applied", rule=plan["rule"], did=dest, extension=own_ext,
                    to_type=plan["reroute"]["type"], to_value=plan["reroute"]["value"])
                route_type, route_value = plan["reroute"]["type"], plan["reroute"]["value"]
                # The QUEUE branch names the queue off this block, as it does
                # for the number's own closed-hours route.
                biz_hours = plan["reroute"]
            else:
                if plan["person_seconds"] is not None and plan["ring_seconds"] != company_ring_seconds(db_name, company_uuid):
                    log("info", "person rule applied", rule="ring time", did=dest, extension=own_ext,
                        seconds=plan["ring_seconds"], person=plan["person_seconds"])
                ring_seconds = plan["ring_seconds"]
                # The person's own devices, order and ring time (person_endpoints).
                # Tied to this extension: if a rule below sends the call to a
                # colleague instead, the colleague rings the ordinary way.
                if plan.get("endpoints"):
                    person_bridge = render_bridge(plan["endpoints"], own_ext, domain,
                                                  external=person_external_leg(company_uuid),
                                                  logins=desk_logins(company_uuid, own_ext)) or None
                    person_bridge_ext = own_ext
                    if plan["endpoints"].get("source") == "rows":
                        log("info", "person devices", did=dest, extension=own_ext,
                            plan=describe_endpoints(plan["endpoints"]))
                if plan["after_ring"]:
                    log("info", "person rule applied", rule="busy or no answer", did=dest, extension=own_ext,
                        to_type=plan["after_ring"]["type"], to_value=plan["after_ring"]["value"])
                    after_ring = person_after_ring_actions(plan["after_ring"], own_ext, domain, company_uuid)
                elif plan["after_ring_skipped"]:
                    log("info", "person's busy/no-answer destination cannot run after the ring yet, ending as today",
                        did=dest, extension=own_ext, to_type=plan["after_ring_skipped"])
        except Exception as e:
            log("error", "person rules could not be judged, ringing as today: %s" % e,
                did=dest, extension=route_value)
            ring_seconds = None
            after_ring = []
            person_bridge, person_bridge_ext = None, None

    # person_states: whichever extension is about to be bridged - the one
    # dialled, or the colleague a forward-all rule picked - must be ACTIVE. A
    # suspended, invited-only or removed person has no phone on the switch
    # (the directory refuses them), so ringing them is a guaranteed failure
    # that ends in silence. The number's own closed-hours destination is the
    # admin's stated answer for "nobody is here"; failing that, the person's
    # voicemail. No ring means no ring-time and no after-ring rule.
    if route_type == "EXTENSION":
        try:
            own_ext = str(route_value or "").strip()
            person_state = person_switch_state(company_uuid, own_ext)
            if person_state and person_state != PERSON_STATE_ACTIVE:
                closed_block = _as_object(call_handling.get("closed_hours"))
                closed_type = str(closed_block.get("type") or "").strip().upper()
                closed_value = closed_block.get("value") or ""
                if closed_type and closed_value and not (closed_type == "EXTENSION" and str(closed_value).strip() == own_ext):
                    log("info", "person unavailable, using the number's closed-hours destination",
                        did=dest, extension=own_ext, state=person_state, to_type=closed_type, to_value=closed_value)
                    route_type, route_value = closed_type, closed_value
                    biz_hours = closed_block
                else:
                    log("info", "person unavailable, using voicemail",
                        did=dest, extension=own_ext, state=person_state)
                    route_type = "VOICEMAIL"
                ring_seconds = None
                after_ring = []
        except Exception as e:
            log("error", "person state could not be judged, ringing as today: %s" % e,
                did=dest, extension=route_value)

    if route_type == "EXTENSION":
        target_ext = route_value
        recording_mode = effective_recording_policy(
            db_name, company_uuid, extension=target_ext)
        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "set", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
            {"application": "set", "data": f"call_timeout={ring_seconds or company_ring_seconds(db_name, company_uuid)}"},
            {"application": "set", "data": "continue_on_fail=true"},
            {"application": "set", "data": "hangup_after_bridge=true"},
        ] + call_audio_actions(db_name, company_uuid, target_ext, did_media=forward_actions.get("media")) + (recording_actions(company_uuid, caller_number=params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI")) if (should_record(recording_mode, "inbound") or should_record(coaching_recording_mode(db_name, target_ext), "inbound")) else []) + (ondemand_actions(company_uuid, "peer") if company_on_demand_enabled(db_name) else []) + [
            {"application": "bridge", "data": (person_bridge if person_bridge and person_bridge_ext == target_ext else None)
                or (desk_legs(company_uuid, target_ext, domain, alone=True)
                    if room_phone_by_extension(company_uuid, target_ext)
                    else person_bridge_legs(company_uuid, target_ext, domain))},
        ] + after_ring
        return build_internal_xml("public", f"inbound-{dest}", channel_guard + actions)

    if route_type == "DEPARTMENT":
        # A Group rings several people at once. Everything it needs lives on the
        # group's own record, not on the number: who is in it, how long to ring
        # and where the caller goes when nobody answers.
        #
        # Before this branch existed the type fell through to "unhandled route
        # type", which returns NOT_FOUND - and a caller heard the switch's own
        # busy treatment and was hung up on. That is the whole bug: the Groups
        # screen has always been able to save a number to a group, and the
        # switch has never known what one is.
        group = department_record(db_name, route_value)
        group_name = str(biz_hours.get("name") or (group or {}).get("name") or route_value)
        members = (group or {}).get("extensions") or []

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

        # `after_ring` is the NUMBER's own no-answer rule. The group's failover
        # is what its own screen configured, so that wins where it is set; the
        # number's rule is the fallback, exactly as it is for a single extension.
        group_after = []
        # MCM_C10_GROUP_MAILBOX: the group's OWN mailbox wins over its failover. A
        # group that has not been given one falls through to exactly the
        # failover rule that has always run here.
        group_after = group_mailbox_actions(db_name, company_uuid, group)
        if not group_after and group and group.get("failover"):
            group_after = person_after_ring_actions(
                group["failover"], group.get("extension") or "", domain, company_uuid)
        fallback = group_after or after_ring

        if not members:
            # An empty or unreadable group. Say so in the log - this is a setting
            # somebody needs to fix - and still land the caller somewhere rather
            # than dropping them into the busy treatment this branch exists to
            # stop. A caller must never be hung up on without being told why.
            if group_all_busy:
                log("info", "every member is on a call, using the group's fallback", did=dest,
                    group=route_value, name=group_name)
            else:
                log("warn", "group has no members to ring", did=dest,
                    group=route_value, name=group_name)
            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": "call_blocked=" + ("group-busy" if group_all_busy else "group-empty")},
                {"application": "answer", "data": ""},
            ] + (fallback or [{"application": "hangup", "data": "NORMAL_CLEARING"}])
            return build_internal_xml("public", f"group-{dest}", channel_guard + actions)

        ring_for = group.get("timeout") or ring_seconds or company_ring_seconds(db_name, company_uuid)
        # MCM_RING_ROTATION: route_value is the group's uuid, and is what the
        # rotation counter is kept per. Without it round robin has nothing to
        # rotate against and falls back to the saved order.
        target = department_bridge_target(members, domain, group.get("strategy") or "ring_all", company_uuid, group_key=route_value)
        recording_mode = effective_recording_policy(
            db_name, company_uuid, did_row.get("site_uuid"))

        log("info", "routing to group", did=dest, group=group_name,
            members=len(members), strategy=group.get("strategy"), timeout=ring_for)

        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "set", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
            # Reporting reads these off the channel, the same way the queue
            # branch tags a queue call.
            {"application": "set", "data": f"sip_h_X-DID={dest}"},
            {"application": "set", "data": "sip_h_X-ForwardType=DEPARTMENT"},
            {"application": "set", "data": f"sip_h_X-ForwardValue={route_value}"},
            {"application": "set", "data": f"sip_h_X-ForwardName={group_name}"},
            {"application": "set", "data": f"group_members={','.join(members)}"},
            {"application": "set", "data": f"call_timeout={ring_for}"},
            {"application": "set", "data": "continue_on_fail=true"},
            {"application": "set", "data": "hangup_after_bridge=true"},
        ] + call_audio_actions(db_name, company_uuid, None, did_media=forward_actions.get("media")) + (recording_actions(company_uuid, caller_number=params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI")) if should_record(recording_mode, "inbound") else []) + (
            ondemand_actions(company_uuid, "peer") if company_on_demand_enabled(db_name) else []
        ) + [
            {"application": "bridge", "data": target},
        ] + fallback
        return build_internal_xml("public", f"group-{dest}", channel_guard + actions)

    if route_type == "OPERATORS":
        # MCM_C13_ROUTING_OPTIONS: ring the people this configuration names.
        # Reuses the group renderer, so the ring strategy, the desk phones and
        # the browser phones behave exactly as they do for a Group.
        operators = c13_members or [m for m in str(route_value or "").split(",") if m]
        if not operators:
            log("warn", "routing configuration named no operators, using voicemail", did=dest)
            route_type, route_value = "VOICEMAIL", str(did_row.get("owner_uuid") or dest)
        else:
            target = department_bridge_target(operators, domain, c13_strategy or "ring_all",
                                              company_uuid, group_key="c13-%s" % dest)
            recording_mode = effective_recording_policy(
                db_name, company_uuid, did_row.get("site_uuid"))
            log("info", "routing to the configured operators", did=dest,
                members=len(operators), strategy=c13_strategy or "ring_all")
            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
                {"application": "set", "data": f"sip_h_X-DID={dest}"},
                {"application": "set", "data": f"group_members={','.join(operators)}"},
                {"application": "set", "data": f"call_timeout={ring_seconds or company_ring_seconds(db_name, company_uuid)}"},
                {"application": "set", "data": "continue_on_fail=true"},
                {"application": "set", "data": "hangup_after_bridge=true"},
            ] + call_audio_actions(db_name, company_uuid, None, did_media=forward_actions.get("media")) + (
                recording_actions(company_uuid, caller_number=params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI")) if should_record(recording_mode, "inbound") else []
            ) + [
                {"application": "bridge", "data": target},
            ] + (after_ring or [
                # Never silence: the first operator's mailbox takes the message.
                {"application": "set", "data": f"accountcode={company_uuid}"},
                {"application": "set", "data": f"vm_target_extension={operators[0]}"},
                {"application": "answer", "data": ""},
                {"application": "lua", "data": FS_SCRIPTS + "save-voicemail.lua"},
            ])
            return build_internal_xml("public", f"operators-{dest}", channel_guard + actions)

    if route_type == "VOICEMAIL":
        target_ext = route_value
        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            # The recording script reads both of these off the channel. It files
            # the message under `accountcode`, so this is what separates one
            # company's voicemail from another's on disk.
            {"application": "set", "data": f"accountcode={company_uuid}"},
            {"application": "set", "data": f"vm_target_extension={target_ext}"},
        ] + voicemail_notify_actions(db_name, target_ext) + [
            {"application": "answer", "data": ""},
        # person_rules: the person's own greeting, if they saved one and it
        # can be fetched, played before the beep. Otherwise the beep alone,
        # as today.
        ] + person_greeting_actions(company_uuid, target_ext) + voicemail_limit_actions(company_uuid) + [
            # Not the `voicemail` application: mod_voicemail is not loaded on
            # this system and cannot be. This is the path the old generator
            # used, and it needs no module and no sound files - the beep is a
            # generated tone.
            {"application": "lua", "data": FS_SCRIPTS + "save-voicemail.lua"},
        ]
        return build_internal_xml("public", f"voicemail-{dest}", channel_guard + actions)

    if route_type == "IVR":
        # route_value is the IVR's UUID, and the generated ivr.conf names each
        # menu by that same UUID, so it is passed straight through.
        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "set", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
            {"application": "set", "data": f"sip_h_X-DID={dest}"},
            {"application": "answer", "data": ""},
        ] + (recording_actions(company_uuid, caller_number=params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI")) if should_record(effective_recording_policy(db_name, company_uuid, did_row.get("site_uuid")), "inbound") else []) + [
            {"application": "ivr", "data": route_value},
        ]
        return build_internal_xml("public", f"ivr-{dest}", channel_guard + actions)

    if route_type == "QUEUE":
        # The queue's own record travels with the number, so its name and
        # extension come from there rather than another database read on the
        # call path. `label`/`name` is what a supervisor sees in reporting.
        queue_name = str(biz_hours.get("name") or biz_hours.get("label") or route_value)
        queue_exten = str(biz_hours.get("extension") or "")

        # The audio this queue's admin actually chose. Read from the queue record
        # rather than the number's routing, because that is where the greetings
        # are saved - and fetched to disk first, because the files live in object
        # storage and FreeSWITCH can only play what it can open.
        #
        # Both lists are empty whenever anything is missing or slow, and the
        # script then plays the stock hold music it always did. Silence on a
        # waiting caller is worse than the wrong music.
        queue_welcome, queue_audio = queue_audio_actions(route_value, company_uuid, log=log)

        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "set", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
            # Read by callcenter-queue.lua, lines 27-31. The uuid is how the
            # agent lookup finds the queue; the rest is what it reports itself as.
            {"application": "set", "data": f"sip_h_X-Queue={route_value}"},
            {"application": "set", "data": f"cc_queue_name={queue_name}"},
            {"application": "set", "data": f"cc_queue_exten={queue_exten}"},
        ] + ([
            # The caller chose this on the menu; the script hands it to the
            # picker, which requires it for this call on top of the queue's own skills.
            {"application": "set", "data": "cc_selected_skill=%s" % str(biz_hours.get("selected_skill") or "").strip()},
        ] if str(biz_hours.get("selected_skill") or "").strip() else []) + [
            {"application": "set", "data": f"sip_h_X-DID={dest}"},
            {"application": "set", "data": f"sip_h_X-ForwardType=QUEUE"},
            {"application": "set", "data": f"sip_h_X-ForwardValue={route_value}"},
            {"application": "set", "data": f"sip_h_X-ForwardName={queue_name}"},
            # Answered before the script runs: a caller waiting in a queue has to
            # hear hold music, and there is nothing to play down an unanswered
            # channel.
            {"application": "answer", "data": ""},
            # Ring strategy and queue timeout are left unset on purpose - see the
            # header. The script defaults them and the lookup service uses the
            # strategy stored on the queue, which is what an admin chose.
        ] + queue_member_ring_actions(route_value, db_name, company_uuid) + queue_audio + queue_welcome + (
            recording_actions(company_uuid, caller_number=params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI")) if should_record(effective_recording_policy(db_name, company_uuid, did_row.get("site_uuid")), "inbound") else []
        ) + voicemail_limit_actions(company_uuid) + [
            {"application": "lua", "data": FS_SCRIPTS + "callcenter-queue.lua"},
        ]
        return build_internal_xml("public", f"queue-{dest}", channel_guard + campaign_callback_headers + actions)

    if route_type == "PHONE":
        # Forward to an ordinary outside number. Everything about reaching the
        # carrier - prefixes, codecs, the route via Kamailio - is reused from the
        # outbound branch rather than restated, so there is one place to fix it.
        target = str(route_value or "").strip()
        if not target:
            log("warn", "number is forwarded to a phone but no number is set", did=dest)
            return NOT_FOUND_TPL

        provider = get_outbound_provider()
        if not provider:
            log("error", "cannot forward to a phone, no outbound provider", did=dest)
            return NOT_FOUND_TPL

        provider_ip = provider["host_ip_outbound"]
        formatted = format_outbound_number(target, provider)
        # The dialled number is one this company owns, so the carrier will accept
        # it as caller ID. Passing the original caller's number through is what
        # gets a forward rejected, and a rejected forward is a lost call.
        fwd_caller_id = re.sub(r"^\\+", "", str(dest or ""))

        log("info", "forwarding to an outside number", did=dest, to=target,
            formatted=formatted, provider=provider["name"])

        actions = [
            {"application": "export", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "set", "data": f"effective_caller_id_number={fwd_caller_id}"},
            {"application": "export", "data": "sip_h_X-Billable=Y"},
            {"application": "export", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
            {"application": "export", "data": "sip_h_X-Outbound=Y"},
            {"application": "export", "data": f"sip_h_X-Outbound-Row-Owner={company_uuid}"},
            {"application": "set", "data": f"provider_uuid={provider['uuid']}"},
            {"application": "set", "data": f"call_timeout={company_ring_seconds(db_name, company_uuid)}"},
            {"application": "set", "data": "continue_on_fail=true"},
            {"application": "set", "data": "hangup_after_bridge=true"},
        ] + (recording_actions(company_uuid, caller_number=params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI")) if should_record(effective_recording_policy(db_name, company_uuid, did_row.get("site_uuid")), "inbound") else []) + [
            {"application": "bridge", "data": outbound_dialstring(provider, target, fwd_caller_id)},
        ]
        return build_internal_xml("public", f"forward-{dest}", channel_guard + actions)

    if route_type in ("GREETING", "MESSAGE"):
        # Play a recording, then end the call. The file is the tenant's own
        # greeting, fetched into the mounted sounds directory exactly as a
        # queue's welcome message is.
        file_name = str(route_value or "").strip()
        path = fetch_greeting(company_uuid, file_name, log=log) if file_name else None
        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "answer", "data": ""},
        ]
        if path:
            actions.append({"application": "playback", "data": path})
        else:
            log("warn", "greeting could not be fetched, ending the call", did=dest, file=file_name)
        actions.append({"application": "hangup", "data": "NORMAL_CLEARING"})
        return build_internal_xml("public", f"greeting-{dest}", channel_guard + actions)
    if route_type == "HANGUP":
        # The owner chose not to take calls on this number. Refusing plainly is
        # not the same as breaking: NORMAL_CLEARING is what a phone reports as an
        # ended call rather than a fault.
        log("info", "number is set to hang up", did=dest)
        actions = [
            {"application": "set", "data": "call_blocked=owner-set-hangup"},
            {"application": "hangup", "data": "NORMAL_CLEARING"},
        ]
        return build_internal_xml("public", f"hangup-{dest}", channel_guard + actions)

    log("warn", "unhandled route type", route_type=route_type, did=dest)
    return NOT_FOUND_TPL


def campaign_queue_record(queue_key):
    """Name, extension and company of the queue a campaign call is heading into.

    The originator sends the queue's record id. An older campaign may still
    carry the queue's extension number instead, so that is accepted too, with
    the domain the leg belongs to. None when nothing matches; the caller then
    ends the call rather than parking it on nothing.
    """
    from queue_media import _queues_collection

    key = str(queue_key or "").strip()
    if not key:
        return None
    collection = _queues_collection()
    if collection is None:
        return None
    # `settings` carries the campaign's ring / no-agent / total-wait seconds
    # (campaign_queue_timing reads them); without it every campaign leg ran
    # on the 45/10 fallbacks and the script's own 45 s ring.
    projection = {"name": 1, "extension": 1, "company_uuid": 1, "domain": 1, "campaign_uuid": 1, "settings": 1}
    try:
        from bson import ObjectId

        if len(key) == 24:
            try:
                record = collection.find_one({"_id": ObjectId(key)}, projection)
                if record:
                    return record
            except Exception:
                pass
        ident, _, domain = key.partition("@")
        query = {"extension": ident, "type": "CAMPAIGN"}
        if domain:
            query["domain"] = domain
        return collection.find_one(query, projection)
    except Exception as e:
        log("warn", "campaign queue lookup failed", queue=key, error=str(e))
        return None


CALLIE_IVR = "/etc/freeswitch/sounds/en/us/callie/ivr/8000/"
CALLIE_DIGITS = "/etc/freeswitch/sounds/en/us/callie/digits/8000/"


def abandoned_call_actions(caller_id, no_agent_media=None):
    """What a customer hears when no agent could take the campaign call.

    The campaign's own "no agent available" recording when it has one - that is
    the message the administrator wrote for exactly this moment, and it is the
    one the rules on abandoned calls expect.

    With no recording chosen, the old sequence: who called (the campaign's own
    number, digit by digit, since the switch cannot speak a name) and that they
    may call it back. It is not a good message - reading a number out one digit
    at a time is what the owner heard and called a bad voicemail - but it is
    better than hanging up on somebody in silence, so it stays as the floor.

    Runs only when the queue script returns without bridging; a bridged call
    never gets here.
    """
    if no_agent_media:
        return [
            {"application": "set", "data": "mcm_campaign_abandoned=true"},
            {"application": "playback", "data": no_agent_media},
            {"application": "hangup", "data": "NORMAL_CLEARING"},
        ]
    digits = [c for c in str(caller_id or "") if c.isdigit()]
    if len(digits) == 11 and digits[0] == "1":
        digits = digits[1:]
    actions = [
        {"application": "set", "data": "mcm_campaign_abandoned=true"},
        {"application": "playback", "data": CALLIE_IVR + "ivr-im_sorry.wav"},
        {"application": "playback", "data": CALLIE_IVR + "ivr-please_return_our_call_at.wav"},
    ]
    for d in digits:
        actions.append({"application": "playback", "data": CALLIE_DIGITS + d + ".wav"})
    actions += [
        {"application": "playback", "data": CALLIE_IVR + "ivr-thank_you.wav"},
        {"application": "hangup", "data": "NORMAL_CLEARING"},
    ]
    return actions



def campaign_media_path(db_name, company_uuid, media_uuid):
    """Local path of a company voicemail message chosen on the campaign form
    (an ivrfiles row id), fetched once from object storage like the queue
    greetings are. None when the id is unknown or the file cannot be had."""
    key = str(media_uuid or "").strip()
    if not key or not db_name:
        return None
    try:
        from queue_media import fetch_greeting, safe_name
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT filename FROM `%s`.ivrfiles WHERE uuid = %%s LIMIT 1" % db_name, (key,))
            row = cur.fetchone()
        name = safe_name((row or {}).get("filename"))
        if not name:
            log("warn", "campaign voicemail message not found", media=key, db=db_name)
            return None
        return fetch_greeting(company_uuid, name, log=log)
    except Exception as e:
        log("error", "campaign voicemail message lookup failed: %s" % e, media=key, db=db_name)
        return None


def campaign_queue_timing(record, key, fallback):
    """One timing off a campaign queue's settings, as a positive int.

    queue_timeout lives under ring_strategy.max_wait_time (as a string, the
    way the queue form stores it); member_ring_timeout and no_agent_timeout sit
    at the top of settings. Anything missing or not a positive number gives
    the fallback, so an old queue behaves exactly as before.
    """
    try:
        settings = (record or {}).get("settings") or {}
        if key == "queue_timeout":
            raw = ((settings.get("ring_strategy") or {}).get("max_wait_time") or {}).get("queue_timeout")
        else:
            raw = settings.get(key)
        value = int(float(str(raw).strip()))
        return value if value > 0 else fallback
    except (TypeError, ValueError, AttributeError):
        return fallback


# How long an answered campaign customer may be kept on the line waiting for a
# free agent. The floor is two seconds because a campaign that wants no wait at
# all is asking for the customer to be dropped the instant nobody is free, and
# one second of grace costs nothing; the ceiling is five minutes because past
# that the carrier bill, not the customer's patience, is the binding constraint.
CUSTOMER_WAIT_MIN = 2
CUSTOMER_WAIT_MAX = 300


def campaign_customer_wait(record):
    """The campaign's own answer to "how long may this customer wait?".

    Read from `settings.customer_wait_seconds` on the campaign's queue, which
    campaign-api copies verbatim from the campaign's own settings on every save.

    None when the campaign has not saved one - a campaign from before the
    setting existed, or an inbound queue, which must keep exactly the behaviour
    it had. The caller then falls back to the queue's derived no_agent_timeout
    as it always did.
    """
    try:
        settings = (record or {}).get("settings") or {}
        raw = settings.get("customer_wait_seconds")
        if raw is None or str(raw).strip() == "":
            return None
        value = int(float(str(raw).strip()))
    except (TypeError, ValueError, AttributeError):
        return None
    if value <= 0:
        return None
    return max(CUSTOMER_WAIT_MIN, min(CUSTOMER_WAIT_MAX, value))


def campaign_amd_actions(params, db_name, company_uuid):
    """The detection step for a campaign leg, or [] when the campaign did not
    ask for it. campaign-amd.lua listens for a few seconds after the answer:
    a machine leg ends there (hang-up, or a message first), a person's leg
    returns and the actions after this one ring the queue."""
    if str(params.get("variable_mcm_amd_enabled") or "").strip() != "1":
        return []
    action = str(params.get("variable_mcm_amd_action") or "HANGUP").strip().upper()
    if action not in ("HANGUP", "VOICEMAIL"):
        action = "HANGUP"
    actions = [{"application": "set", "data": "mcm_amd_action=%s" % action}]
    if action == "VOICEMAIL":
        path = campaign_media_path(db_name, company_uuid, params.get("variable_mcm_amd_media_uuid"))
        if path:
            actions.append({"application": "set", "data": "mcm_amd_media=%s" % path})
        else:
            # No message to leave: the machine still gets hung up on rather
            # than tying up an agent.
            log("warn", "campaign voicemail message unavailable, machines will be hung up on",
                campaign=params.get("variable_sip_h_X-CampaignUuid") or "")
            actions.append({"application": "set", "data": "mcm_amd_action=HANGUP"})
    actions.append({"application": "lua", "data": FS_SCRIPTS + "campaign-amd.lua"})
    return actions


QUEUE_CALLBACK_TYPE = "QUEUE_CALLBACK"
QUEUE_CALLBACK_PROMPT = "/etc/freeswitch/sounds/mcm/queue/callback-return.wav"
QUEUE_CALLBACK_ANSWER_VARIABLE = "cc_callback_answer"


def is_queue_callback_leg(params):
    """True when this leg was originated for an in-queue callback."""
    return str(params.get("variable_sip_h_X-CampaignType") or "").strip().upper() == QUEUE_CALLBACK_TYPE


def queue_callback_prompt(presented_number, exists=os.path.exists):
    """The file_string the customer hears before pressing 1. A recording
    made for the purpose when the switch has one; the stock phrases
    otherwise: hello / this is a call from / <the number they dialled> /
    to accept press one / or / to reject, hang up."""
    if exists(QUEUE_CALLBACK_PROMPT):
        return QUEUE_CALLBACK_PROMPT
    digits = [c for c in str(presented_number or "") if c.isdigit()]
    if len(digits) == 11 and digits[0] == "1":
        digits = digits[1:]
    parts = [CALLIE_IVR + "ivr-hello.wav", CALLIE_IVR + "ivr-this_is_a_call_from.wav"]
    parts += [CALLIE_DIGITS + d + ".wav" for d in digits]
    parts += [CALLIE_IVR + "ivr-to_accept_press_one.wav", CALLIE_IVR + "ivr-or.wav",
              CALLIE_IVR + "ivr-to_reject_hangup.wav"]
    return "file_string://" + "!".join(parts)


def build_queue_callback_dialplan(params, domain):
    """The answered return leg of an in-queue callback. See the patch header."""
    queue_key = params.get("variable_sip_h_X-ForwardValue") or params.get("variable_forward_value") or ""
    callback_id = str(params.get("variable_sip_h_X-ContactUuid") or "").strip()
    customer = str(params.get("variable_sip_h_X-ContactNumber") or params.get("Caller-Destination-Number") or "").strip()
    presented = str(params.get("variable_effective_caller_id_number") or params.get("variable_sip_h_X-DID") or "").strip()
    company_uuid = params.get("variable_company_uuid") or params.get("variable_accountcode") or ""
    answer = str(params.get("variable_%s" % QUEUE_CALLBACK_ANSWER_VARIABLE) or "").strip()
    # Whether the question has been put. Keyed on its own marker, not on the
    # answer: no key pressed leaves the answer empty, and re-asking on empty
    # would ask for ever.
    asked = str(params.get("variable_cc_callback_asked") or "").strip() == "1"

    record = campaign_queue_record(queue_key)
    if not record or not callback_id:
        log("warn", "queue callback has no queue or no id, ending", queue=queue_key, callback=callback_id, to=customer)
        return build_internal_xml("campaign", "outbound", [
            {"application": "log", "data": "WARNING queue callback without a queue or id (%s / %s), hanging up" % (queue_key, callback_id)},
            {"application": "hangup", "data": "NO_ROUTE_DESTINATION"},
        ])

    queue_uuid = str(record.get("_id"))
    queue_name = str(record.get("name") or queue_uuid)
    queue_exten = str(record.get("extension") or "")
    company_uuid = str(record.get("company_uuid") or company_uuid or "")
    if not domain:
        domain = str(record.get("domain") or "")
    db_name = domain_to_dbname(domain) if domain else ""

    identity = [
        {"application": "set", "data": "sip_h_X-Domain=%s" % domain},
        {"application": "set", "data": "company_uuid=%s" % company_uuid},
        {"application": "set", "data": "sip_h_X-Billing-Owner-UUID=%s" % company_uuid},
        {"application": "set", "data": "sip_h_X-Queue=%s" % queue_uuid},
        {"application": "set", "data": "cc_queue_name=%s" % queue_name},
        {"application": "set", "data": "cc_queue_exten=%s" % queue_exten},
        # A queue call from here on, whatever the originate said: the agent
        # leg then carries the answer hook that measures the wait.
        {"application": "set", "data": "sip_h_X-ForwardType=QUEUE"},
        {"application": "set", "data": "forward_type=QUEUE"},
        {"application": "set", "data": "sip_h_X-ForwardValue=%s" % queue_uuid},
        {"application": "set", "data": "sip_h_X-ForwardName=%s" % queue_name},
        {"application": "set", "data": "sip_h_X-DID=%s" % presented},
        {"application": "set", "data": "cc_callback_return=1"},
        {"application": "set", "data": "cc_callback_id=%s" % callback_id},
        # The customer is the caller of this interaction.
        {"application": "set", "data": "effective_caller_id_number=%s" % customer},
        {"application": "set", "data": "effective_caller_id_name=Callback"},
    ]

    if not asked:
        log("info", "queue callback answered, asking the customer", queue=queue_uuid, callback=callback_id, to=customer)
        return build_internal_xml("campaign", "outbound", identity + [
            {"application": "set", "data": "cc_callback_asked=1"},
            {"application": "answer", "data": ""},
            {"application": "sleep", "data": "600"},
            {"application": "play_and_get_digits", "data": "1 1 2 6000 # %s '' %s [12]" % (
                queue_callback_prompt(presented), QUEUE_CALLBACK_ANSWER_VARIABLE)},
            # Back into this context with the answer on the channel.
            {"application": "transfer", "data": "callback-answer XML campaign"},
        ])

    if answer != "1":
        outcome = "declined" if answer == "2" else "no_input"
        log("info", "queue callback not accepted", queue=queue_uuid, callback=callback_id, outcome=outcome)
        return build_internal_xml("campaign", "outbound", identity + [
            {"application": "set", "data": "cc_callback_outcome=%s" % outcome},
            {"application": "playback", "data": CALLIE_IVR + "ivr-thank_you.wav"},
            # The queue script only reports the outcome and hangs up on this path.
            {"application": "lua", "data": FS_SCRIPTS + "callcenter-queue.lua"},
            {"application": "hangup", "data": "NORMAL_CLEARING"},
        ])

    log("info", "queue callback accepted, joining the queue at the front", queue=queue_uuid, callback=callback_id, to=customer)
    queue_welcome, queue_audio = queue_audio_actions(queue_uuid, company_uuid, log=log)
    actions = identity + [
        {"application": "set", "data": "cc_callback_accepted=1"},
        {"application": "playback", "data": CALLIE_IVR + "ivr-hold_connect_call.wav"},
    ] + queue_member_ring_actions(queue_uuid, db_name, company_uuid) + queue_audio + (
        recording_actions(company_uuid, direction="outbound")
        if db_name and should_record(company_recording_policy(db_name), "outbound") else []
    ) + [
        {"application": "lua", "data": FS_SCRIPTS + "callcenter-queue.lua"},
        {"application": "hangup", "data": "NORMAL_CLEARING"},
    ]
    return build_internal_xml("campaign", "outbound", actions)


def build_campaign_dialplan(params, domain):
    """The answered leg of a server-placed campaign call: drop it into the
    campaign's queue so an agent is rung, or end it cleanly."""
    queue_key = params.get("variable_sip_h_X-ForwardValue") or params.get("variable_forward_value") or ""
    company_uuid = params.get("variable_company_uuid") or params.get("variable_accountcode") or ""
    campaign_uuid = params.get("variable_sip_h_X-CampaignUuid") or ""
    campaign_name = params.get("variable_sip_h_X-CampaignName") or ""
    contact_number = params.get("variable_sip_h_X-ContactNumber") or params.get("Caller-Destination-Number", "")
    # The one skill the lead names (the originator's sip_h_X-RequiredSkill);
    # empty when it names none. Only a non-empty value reaches the queue
    # script: it treats "" as "no extra skill" already.
    required_skill = str(params.get("variable_sip_h_X-RequiredSkill") or "").strip()
    # The value lands in the dialplan XML verbatim (build_internal_xml does not
    # escape action data): only a plain identifier (a skill _id) may pass.
    if required_skill and not re.fullmatch(r"[A-Za-z0-9_.:-]{1,64}", required_skill):
        log("warn", "campaign leg names an invalid skill id, ignoring it", skill=required_skill[:80], queue=queue_key)
        required_skill = ""

    record = campaign_queue_record(queue_key)
    if not record:
        log("warn", "campaign call has no queue to land in", queue=queue_key, campaign=campaign_uuid, to=contact_number)
        return build_internal_xml("campaign", "outbound", [
            {"application": "log", "data": "WARNING campaign call with no queue (%s), hanging up" % queue_key},
            {"application": "hangup", "data": "NO_ROUTE_DESTINATION"},
        ])

    queue_uuid = str(record.get("_id"))
    queue_name = str(record.get("name") or campaign_name or queue_uuid)
    queue_exten = str(record.get("extension") or "")
    company_uuid = str(record.get("company_uuid") or company_uuid or "")
    if not domain:
        domain = str(record.get("domain") or "")
    db_name = domain_to_dbname(domain) if domain else ""

    log("info", "campaign call answered, routing to queue", campaign=campaign_uuid, queue=queue_uuid,
        queue_name=queue_name, to=contact_number, domain=domain)

    queue_welcome, queue_audio = queue_audio_actions(queue_uuid, company_uuid, log=log)

    # Recording: the campaign's own switch first, the company default second.
    # Before 13 Sep only the company default was read, so a campaign with
    # Call Recording switched on recorded nothing.
    campaign_mode = campaign_recording_policy(campaign_uuid or str(record.get("campaign_uuid") or ""))
    record_mode = campaign_mode if campaign_mode != "off" else (
        company_recording_policy(db_name) if db_name else "off")
    record_this_call = should_record(record_mode, "outbound")
    log("info", "campaign recording rule", campaign=campaign_uuid, queue=queue_uuid,
        campaign_rule=campaign_mode, effective=record_mode, recording=record_this_call)

    # How long this answered customer may wait for a free agent.
    #
    # The campaign's own setting first. Without one, the queue's derived
    # no_agent_timeout, which is what every campaign ran on before today - and
    # which campaign-api sets from compliance_abandon_seconds, so it is usually
    # 2. That is the accounting line being used as a behaviour, and it is the
    # bug this setting exists to let the owner out of.
    campaign_wait = campaign_customer_wait(record)
    if campaign_wait is None:
        campaign_wait = campaign_queue_timing(record, "no_agent_timeout", 10)

    # The script cuts every caller at cc_queue_timeout whatever the wait budget
    # says, and campaign-api writes that as ring + abandon + 3 - about 35
    # seconds. A two-minute wait would have been cut at 35 and the new setting
    # would have looked like it did nothing. Raised to fit the wait plus one
    # full ring, never lowered: a queue that already allows longer keeps it.
    campaign_total_wait = max(
        campaign_queue_timing(record, "queue_timeout", 45),
        campaign_wait + campaign_queue_timing(record, "member_ring_timeout", 0),
    )
    log("info", "campaign wait budget", campaign=campaign_uuid, queue=queue_uuid,
        wait=campaign_wait, total=campaign_total_wait,
        from_campaign=campaign_customer_wait(record) is not None)

    # What they hear during that wait, when the campaign chose nothing itself.
    # `queue_audio` already carries cc_hold_music when it did. The script's own
    # fallback is a stock "stay on the line" clip rather than music, so the
    # company's hold music is offered first and the switch's own music second.
    campaign_hold_fallback = []
    if not any(a["data"].startswith("cc_hold_music=") for a in queue_audio):
        company_hold = None
        try:
            from queue_media import fetch_greeting

            name, _source = greeting_file_for(db_name, company_uuid, None, "on_hold_music")
            if name:
                company_hold = fetch_greeting(company_uuid, name, log=log)
        except Exception as e:
            # Never fatal. No hold music is a disappointment; a playback
            # pointing at a file that is not there is a dead call.
            log("warn", "campaign hold music not read, using the switch default: %s" % str(e)[:120],
                campaign=campaign_uuid)
        campaign_hold_fallback = [
            {"application": "set", "data": "cc_hold_music=%s" % (company_hold or "local_stream://moh")},
        ]

    # The campaign's own "no agent available" recording, for the moment the
    # wait runs out. Same record and the same enabled/value shape the queue
    # audio is read from; the script never plays it on the campaign abandon
    # path, so the dialplan does it after the script returns.
    campaign_no_agent_media = None
    try:
        from queue_media import enabled_media, fetch_greeting

        no_agent_name = enabled_media(record).get("no_agent_available")
        if no_agent_name:
            campaign_no_agent_media = fetch_greeting(company_uuid, no_agent_name, log=log)
    except Exception as e:
        log("warn", "campaign no-agent recording not read: %s" % str(e)[:120],
            campaign=campaign_uuid)

    # MCM_CAMPAIGN_CONNECT_15SEP: the two costs measured on the switch's own log, 15 Sep 2026.
    # campaign_connect.py holds the reasoning and the unit tests.
    try:
        from campaign_connect import campaign_auto_answer_actions, campaign_initial_media_actions
        connect_actions = (campaign_auto_answer_actions(params, record)
                           + campaign_initial_media_actions(record))
    except Exception as e:
        # Never fatal. Losing these two settings costs the customer five
        # seconds; a dialplan that fails to build costs them the call.
        log("error", "campaign connect settings not applied: " + str(e)[:160],
            campaign=campaign_uuid)
        connect_actions = []

    actions = [
        {"application": "set", "data": "sip_h_X-Domain=%s" % domain},
        {"application": "set", "data": "company_uuid=%s" % company_uuid},
        {"application": "set", "data": "sip_h_X-Billing-Owner-UUID=%s" % company_uuid},
    ] + connect_actions + campaign_amd_actions(params, db_name, company_uuid) + [
        # Read by callcenter-queue.lua: the uuid finds the queue, the rest is
        # what it reports itself as.
        {"application": "set", "data": "sip_h_X-Queue=%s" % queue_uuid},
        {"application": "set", "data": "cc_queue_name=%s" % queue_name},
        {"application": "set", "data": "cc_queue_exten=%s" % queue_exten},
        {"application": "set", "data": "sip_h_X-ForwardName=%s" % queue_name},
    ] + ([
        # Read by callcenter-queue.lua: skill=<id> to the picker, required on
        # top of the queue's own rows (never relaxed for this caller).
        {"application": "set", "data": "cc_selected_skill=%s" % required_skill},
    ] if required_skill else []) + [
        # The customer is already on the line (this leg answered), so a short
        # wait is all that is acceptable before the call counts as abandoned;
        # the dialer will not have placed it unless an agent looked free.
        # The three timings come from the campaign's queue record, which the
        # campaign save writes from the dialer settings: how long one agent is
        # rung, how long an answered caller waits for a free agent before the
        # abandon path, and the total wait. The old fixed 45/10 remain the
        # fallback for a queue saved before those settings existed.
        {"application": "set", "data": "cc_queue_timeout=%s" % campaign_total_wait},
        {"application": "set", "data": "cc_no_agent_timeout=%s" % campaign_wait},
    ] + ([{"application": "set", "data": "cc_call_timeout=%s" % campaign_queue_timing(record, "member_ring_timeout", 0)}]
         if campaign_queue_timing(record, "member_ring_timeout", 0) > 0 else []
    ) + queue_audio + campaign_hold_fallback + queue_welcome + (
        recording_actions(company_uuid, direction="outbound") if record_this_call else []
    ) + [
        {"application": "lua", "data": FS_SCRIPTS + "callcenter-queue.lua"},
    ] + abandoned_call_actions(
        params.get("Caller-Caller-ID-Number") or params.get("variable_effective_caller_id_number"),
        campaign_no_agent_media,
    )
    return build_internal_xml("campaign", "outbound", actions)


def extract_domain(params):
    for key in (
        "variable_sip_h_X-Domain",
        "variable_domain_name",
        "variable_domain",
        "variable_sip_auth_realm",
    ):
        val = params.get(key, "").strip()
        if val and BASE_DOMAIN in val:
            return val
    from_user = params.get("variable_sip_from_host", "")
    if from_user and BASE_DOMAIN in from_user:
        return from_user
    return ""


def referring_party(params):
    """The agent who pressed Transfer, as (extension, domain).

    Read off the Referred-By header that mod_sofia copies onto the leg it
    moves. ("", "") when the header is absent or unreadable, which leaves the
    caller to fall back on the leg's own username.
    """
    raw = params.get("variable_sip_h_Referred-By", "")
    match = re.search(r"sips?:([^@>;\s]+)@([^>;\s]+)", raw)
    if not match:
        return "", ""
    return strip_suffix(match.group(1).strip()), match.group(2).strip()


def extract_username(params):
    for key in ("variable_user_name", "Caller-Username", "variable_sip_from_user"):
        val = params.get(key, "").strip()
        if val:
            return val
    return ""


class DialplanHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length).decode("utf-8")
        params = {k: v[0] for k, v in parse_qs(body).items()}

        log("debug", "dialplan request", path=self.path,
            params={k: v for k, v in sorted(params.items()) if not k.startswith("variable_rtp")})

        context = params.get("Caller-Context", params.get("variable_user_context", ""))
        dest = params.get("Hunt-Destination-Number",
                   params.get("Caller-Destination-Number", ""))
        username = extract_username(params)
        domain = extract_domain(params)
        cid_number = params.get("Hunt-Caller-ID-Number",
                        params.get("Caller-Caller-ID-Number", ""))

        log("info", "dialplan lookup", context=context, domain=domain,
            user=strip_suffix(username), dest=dest, cid=cid_number)

        response = NOT_FOUND_TPL

        # A transfer. FreeSWITCH has moved the OTHER leg - the person still on
        # the line - into TRANSFER_CONTEXT and is asking where the transfer
        # target lives. Answer for it or the switch has no route, and no route
        # on an established leg means hang up: both parties cut off the instant
        # Transfer is pressed.
        #
        # A transfer target is an ordinary destination dialled by the agent who
        # pressed the button, so it takes the internal path unchanged. The moved
        # leg usually still carries that agent's username and X-Domain; when it
        # does not - an inbound caller's leg is named by their phone number -
        # Referred-By names them instead.
        if context == TRANSFER_CONTEXT:
            ref_user, ref_domain = referring_party(params)
            xfer_domain = domain or ref_domain
            user = lookup_user(xfer_domain, username) if xfer_domain and username else None
            if not user and xfer_domain and username:
                user = room_phone_user(xfer_domain, username)
            # The moved leg names one of OUR people, so that person dialled this
            # call. When it names nobody, the leg is an outside caller and the
            # Referred-By fallback below finds the agent instead.
            xfer_leg_is_ours = bool(user)
            if not user and ref_user and ref_domain:
                xfer_domain = ref_domain
                user = lookup_user(xfer_domain, ref_user) or room_phone_user(xfer_domain, ref_user)
            if user:
                response = build_user_dialplan(params, user, xfer_domain, transfer=True,
                                               transfer_dialled=xfer_leg_is_ours)
            else:
                log("warn", "transfer owner not found, the call cannot be routed",
                    user=strip_suffix(username), referred_by=ref_user, domain=xfer_domain)
        elif context in ("internal", "default") and domain and username:
            user = lookup_user(domain, username)
            if not user:
                user = room_phone_user(domain, username)
                if user:
                    log("info", "call from a room phone", user=username, room=user["name"], domain=domain)
            if user:
                response = build_user_dialplan(params, user, domain)
            else:
                log("warn", "user not found for dialplan", user=username, domain=domain)
        elif context == "campaign":
            if is_queue_callback_leg(params):
                response = build_queue_callback_dialplan(params, domain)
            else:
                response = build_campaign_dialplan(params, domain)
        elif context == "public" or (not context and dest):
            did_row = lookup_did(dest)
            if did_row:
                response = build_inbound_dialplan(params, did_row, domain)
            else:
                log("debug", "DID not found", dest=dest)
        elif context in TRANSFER_CONTEXTS:
            response = build_transfer_dialplan(params, context, dest, domain)

        body_bytes = response.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/xml")
        self.send_header("Content-Length", str(len(body_bytes)))
        self.end_headers()
        self.wfile.write(body_bytes)

    def do_GET(self):
        if "/liveness" in self.path or "/health" in self.path:
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"OK")
            return
        self.send_response(404)
        self.end_headers()

    def log_message(self, fmt, *args):
        pass


# ---------------------------------------------------------------------------
# The message waiting light
# ---------------------------------------------------------------------------
#
# A desk phone asks to be told about its mailbox and then waits. Nothing on
# this platform ever answered: mod_voicemail is not loaded, voicemail here is
# our own scripting, and no part of it published mailbox state. So the lamp
# on every desk has been dark since the first phone was provisioned.
#
# This watcher publishes it. Once every tick it asks each company "who has
# unread messages, and how many", and where that answer differs from what the
# switch was last told, it sends a MESSAGE_WAITING event. FreeSWITCH turns the
# event into the NOTIFY each subscribed handset is waiting for.
#
# Why a sweep rather than a hook on the recording:
#
#   * There are three ways into voicemail - two dialplan routes and the queue
#     script - and a hook would have to be added to each and to the next one.
#   * A message is written to the database by the CDR importer seconds AFTER
#     the caller hangs up, so a hook at recording time counts one message too
#     few. The sweep simply notices on its next pass.
#   * A light that turns on and never off is worse than no light. Reading a
#     message is an ordinary database write by the website; only something
#     that re-checks can turn the lamp back off, and the sweep already does.
#   * After a restart the switch is told nothing. The first sweep republishes
#     every lit mailbox, so a restart cannot leave a lamp lying.
#
# Cost is one grouped query per company per tick: 23 companies, measured at
# 1.5 seconds for the whole sweep, on its own thread.

MWI_ENABLED = str(os.environ.get("MWI_ENABLED", "1")).lower() not in ("0", "false", "no")
MWI_TICK_SECONDS = int(os.environ.get("MWI_TICK_SECONDS", "20"))

# (db_name, extension) -> the count the switch has already accepted. A mailbox
# is dropped once it is empty AND the switch has taken the zero, so the table
# holds roughly one entry per lit lamp.
_mwi_pushed = {}

# FreeSWITCH raises MESSAGE_QUERY twice for a single subscribe, and a handset
# re-subscribes on a timer, so the same question arrives repeatedly. Answering
# each one sends the phone another identical NOTIFY for no benefit. account ->
# (count, when).
_mwi_answered = {}
MWI_QUERY_REPEAT_SECONDS = 3


def mwi_tenants(conn):
    """Every company with a database of its own, as (db_name, sip domain).
    The domain is what a handset registered with, so it has to be derived the
    same way round as domain_to_dbname or the event names a mailbox nobody
    subscribed to."""
    out = []
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT db_name FROM companies "
                        "WHERE db_name IS NOT NULL AND db_name <> ''")
            rows = cur.fetchall() or []
    except Exception as e:
        log("warn", "voicemail light: company list unavailable: %s" % e)
        return []
    for row in rows:
        name = str(row.get("db_name") or "").strip()
        if not name.startswith(DATABASE_PREFIX):
            continue
        out.append((name, "%s.%s" % (name[len(DATABASE_PREFIX):], BASE_DOMAIN)))
    return out


def mwi_sweep(conn):
    """One pass over every company. Returns how many lamps changed."""
    changed = 0
    for db_name, domain in mwi_tenants(conn):
        counts = sweep_counts(conn, db_name, log=log)
        if counts is None:
            continue                      # unreadable: leave every lamp alone
        # Our own working copy: the sweep's answer belongs to the caller, and
        # the zeros added below are this pass's business, not the query's.
        counts = dict(counts)
        # A mailbox that was lit and is missing from this answer has been read
        # empty, and must be told so explicitly - absence is not a message.
        for db, ext in list(_mwi_pushed):
            if db == db_name and ext not in counts:
                counts[ext] = 0
        for ext, count in counts.items():
            key = (db_name, ext)
            if _mwi_pushed.get(key) == count:
                continue
            if not count and key not in _mwi_pushed:
                continue          # never lit, so there is no lamp to put out
            accounts = mailbox_accounts(ext, domain,
                                        handset_logins(conn, db_name, ext, log=log))
            if not accounts:
                continue
            sent = 0
            for account in accounts:
                if mwi_push(account, count, log=log):
                    sent += 1
            if sent != len(accounts):
                # Half-told is not told. Leave the record alone and the next
                # pass tries the whole mailbox again.
                log("warn", "voicemail light not fully delivered",
                    extension=ext, domain=domain, sent=sent, of=len(accounts))
                continue
            log("info", "voicemail light %s" % ("on" if count else "off"),
                extension=ext, domain=domain, unread=count, handsets=len(accounts))
            changed += 1
            if count:
                _mwi_pushed[key] = count
            else:
                _mwi_pushed.pop(key, None)
    return changed


def mwi_watcher():
    """The watcher thread. Never dies: the lamp is a courtesy and a failure
    here must not take the dialplan down with it."""
    conn = None
    while True:
        try:
            if conn is None:
                conn = pymysql.connect(**db_kwargs())
            conn.ping(reconnect=True)
            mwi_sweep(conn)
        except Exception as e:
            log("warn", "voicemail light sweep failed: %s" % e)
            try:
                if conn is not None:
                    conn.close()
            except Exception:
                pass
            conn = None
        time.sleep(MWI_TICK_SECONDS)


def mwi_answer_query(conn, account):
    """A handset has just asked about its mailbox. Tell it, whatever the
    answer - including "no messages", which is what puts out a lamp left on by
    a phone that remembers the last thing it was told."""
    extension, domain = account_parts(account)
    if not extension or not domain:
        return False
    db_name = domain_to_dbname(domain)
    count = unread_count(conn, db_name, extension, log=log)
    if count is None:
        return False
    said, when = _mwi_answered.get(account, (None, 0.0))
    if said == count and (time.time() - when) < MWI_QUERY_REPEAT_SECONDS:
        return True                # already told, moments ago; the phone knows
    ok = mwi_push(account, count, log=log)
    if ok:
        _mwi_answered[account] = (count, time.time())
    log("info", "voicemail light answered on request", account=account,
        extension=extension, unread=count, delivered=ok)
    if ok and count:
        # Remember it, or the next sweep would see a change that is not one.
        _mwi_pushed[(db_name, extension)] = count
    return ok


def mwi_query_listener():
    """Answer every handset that asks about its mailbox.

    FreeSWITCH raises MESSAGE_QUERY the instant a phone subscribes and then
    forgets about it: it holds no mailbox state of its own, so a subscription
    that nobody answers gets an empty NOTIFY and the lamp stays dark. Measured
    9 Sep 2026 - a phone that reboots loses its light until the count next
    changes, which for an unread message is never.

    On its own thread, on its own event socket, and it never gives up: the
    connection is remade after any failure.
    """
    conn = None
    backoff = 2
    while True:
        sock = None
        try:
            sock = socket.create_connection((ESL_HOST, ESL_PORT), timeout=10)
            sock.settimeout(None)
            sock.recv(4096)
            sock.sendall(("auth %s\n\n" % ESL_PASSWORD).encode())
            if "+OK" not in sock.recv(4096).decode(errors="replace"):
                raise RuntimeError("event socket refused the password")
            sock.sendall(b"event plain MESSAGE_QUERY\n\n")
            sock.recv(4096)
            log("info", "voicemail light listening for handsets asking")
            backoff = 2
            buf = ""
            while True:
                chunk = sock.recv(8192).decode(errors="replace")
                if not chunk:
                    raise RuntimeError("event socket closed")
                buf += chunk
                # Events arrive one blank-line-separated block at a time.
                while "\n\n" in buf:
                    event, _, buf = buf.partition("\n\n")
                    account = query_account(event)
                    if not account:
                        continue
                    try:
                        if conn is None:
                            conn = pymysql.connect(**db_kwargs())
                        conn.ping(reconnect=True)
                        mwi_answer_query(conn, account)
                    except Exception as e:
                        log("warn", "could not answer a mailbox query: %s" % e, account=account)
                        try:
                            if conn is not None:
                                conn.close()
                        except Exception:
                            pass
                        conn = None
        except Exception as e:
            log("warn", "voicemail light query listener lost the switch: %s" % e)
        finally:
            if sock is not None:
                try:
                    sock.close()
                except Exception:
                    pass
        time.sleep(backoff)
        backoff = min(backoff * 2, 60)


def start_mwi_watcher():
    if not MWI_ENABLED:
        log("info", "voicemail light watcher disabled by MWI_ENABLED")
        return
    threading.Thread(target=mwi_watcher, name="mwi", daemon=True).start()
    threading.Thread(target=mwi_query_listener, name="mwi-query", daemon=True).start()
    log("info", "voicemail light watcher started", every_seconds=MWI_TICK_SECONDS)


def main():
    if not MYSQL_DSN:
        log("fatal", "MYSQL_DSN environment variable is required")
        return

    host, port = LISTEN_ADDR.rsplit(":", 1)
    host = host if host and host != "localhost" else "127.0.0.1"
    port = int(port)

    try:
        conn = get_db()
        conn.ping()
        log("info", "MySQL connection verified OK")
    except Exception as e:
        log("error", f"MySQL connection failed: {e}")

    start_mwi_watcher()

    class _DialplanServer(HTTPServer):
        # A FIXED pool of worker threads answers lookups, so simultaneous call
        # setups do not queue behind one another, while the number of threads -
        # and therefore of database connections - stays bounded. Requests beyond
        # the pool wait in the executor's queue for a moment instead of being
        # refused or spawning a thread each (which is what collapsed the canary).
        request_queue_size = 64
        _pool = ThreadPoolExecutor(max_workers=DIALPLAN_WORKERS, thread_name_prefix="dialplan")

        def process_request(self, request, client_address):
            self._pool.submit(self._serve_one, request, client_address)

        def _serve_one(self, request, client_address):
            try:
                self.finish_request(request, client_address)
            except Exception:
                self.handle_error(request, client_address)
            finally:
                self.shutdown_request(request)

    server = _DialplanServer((host, port), DialplanHandler)
    log("info", "dialplan worker pool", workers=DIALPLAN_WORKERS)
    log("info", f"Dialplan service listening on {host}:{port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
