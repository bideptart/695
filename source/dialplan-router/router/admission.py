"""May this company place this call? And is this an emergency call?

A sibling module beside dialplan_service.py, the same shape as channel_limit.py
and toll_fraud.py: pure functions here, a handful of small anchored calls in the
big file. The 6,755-line router is not restructured.

The order is the platform-account contract, section 3.6:

    emergency -> country allow list -> service status -> wallet

Emergency is first and it is decided before the router's "is this an internal
extension?" test, because that test refuses every 3-to-5 digit number that
matches nobody - which is every emergency number there is.

WHICH WAY EACH CHECK FAILS, and why

  emergency list unreadable   -> OPEN.  The built-in list is used. A database
                                 outage must never stop somebody reaching
                                 emergency services. This is the only check
                                 here that fails open.
  rates service unreachable   -> OPEN for ordinary calls, logged and counted.
                                 Taking every call on the platform down because
                                 one API blipped is worse than the state we are
                                 in today, where nothing is checked at all.
  service status              -> read a SECOND time, straight from the
                                 companies row, so a suspended company stays
                                 refused even while the rates service is down.
                                 Absent column reads as ACTIVE.
  wallet                      -> CLOSED, but only for chargeable outbound.
                                 Never for an internal extension call.
"""

import os
import re
import time
import json
import urllib.parse
import urllib.request

# --- the emergency list ----------------------------------------------------

# The built-in list. It exists only so that a missing table or an unreachable
# database cannot block an emergency call. It is the same set the migration
# seeds; a test compares the two.
FALLBACK_EMERGENCY = [
    ("US", "911", "Emergency services"),
    ("US", "933", "Carrier emergency test line"),
    ("CA", "911", "Emergency services"),
    ("GB", "112", "Emergency services"),
    ("GB", "999", "Emergency services"),
    ("AU", "000", "Emergency services"),
    ("AU", "112", "Emergency services"),
    ("NZ", "111", "Emergency services"),
    ("CN", "110", "Police"),
    ("CN", "119", "Fire"),
    ("JP", "110", "Police"),
    ("JP", "119", "Fire and ambulance"),
    ("IN", "100", "Police"),
    ("IN", "101", "Fire"),
    ("IN", "102", "Ambulance"),
    ("IN", "108", "Emergency services"),
    ("IN", "112", "Emergency services"),
    ("EU", "112", "Emergency services"),
]

# Digits this platform's own routing bolts onto a number, read from
# providers.add_prefix on 181 (reliablesite) on 21 September 2026.
TECHNICAL_PREFIXES = ("77701", "77705", "6732")

SHORT_DIAL_MIN = 3
SHORT_DIAL_MAX = 5

EMERGENCY_CACHE_SECONDS = 300

_emergency_cache = None
_emergency_time = 0.0
_emergency_is_fallback = True
_emergency_warned = False


def digits(value):
    """Only the digits of a dialled string."""
    return re.sub(r"\D", "", str(value or ""))


def _strip_one_prefix(number, may_strip_country_code):
    """One prefix removed, as (candidate, may_strip_country_code) pairs.

    THE COUNTRY-CODE RULE, and why it is this narrow.

    A country code comes off only an explicit "+" form, or a number that
    arrived carrying one of this platform's own technical prefixes. Never off
    a bare leading 1, and never off "0" or "00".

    The reason is measured, not theoretical. Every extension on this platform
    is four digits and 1000 is the commonest one there is:

        1000   -> 000  (Australia's emergency number)   found by the golden test
        01000  -> 000                                   found by the 22 Sep audit
        001000 -> 000                                   found fixing that one

    Three guesses, three ways to turn a call to reception into an emergency
    call. So the guessing stopped: only "+" is unambiguous.

    The cost is that "1911", "01911" and "001911" are not treated as emergency
    calls. 911 is how that number is dialled, and no emergency authority
    publishes the others.
    """
    out = []

    def add(s, allow_cc):
        if len(s) >= SHORT_DIAL_MIN:
            out.append((s, allow_cc))

    if number.startswith("00"):
        # The international prefix comes off, but it does NOT license a country
        # code strip afterwards: 001000 would otherwise become 1000 and then
        # 000. 00911 still matches, because 911 is what is left.
        add(number[2:], False)
    if len(number) > 1 and number.startswith("0"):
        # A single leading "0" is a NATIONAL trunk prefix, so no country code
        # follows it, and stripping one afterwards would be wrong. Without
        # this, 01000 - extension 1000 dialled with a trunk prefix - became
        # 1000 and then 000, Australia's emergency number. The same shape of
        # fault as the bare leading 1, found one digit further out.
        add(number[1:], False)
    if (may_strip_country_code and number.startswith("1")
            and SHORT_DIAL_MIN <= len(number) - 1 <= SHORT_DIAL_MAX):
        add(number[1:], False)
    for prefix in TECHNICAL_PREFIXES:
        if number.startswith(prefix) and len(number) > len(prefix):
            add(number[len(prefix):], True)
    return out


def short_dial_forms(value):
    """Every short reading of a dialled number.

    Two rounds, because a technical prefix can sit in front of a country code:
    777011911 reduces to 1911 and then to 911.
    """
    raw = str(value or "").strip()
    start = digits(raw)
    if not start:
        return []
    # ONLY a leading "+" licenses stripping a country code. Not "00", not "0".
    #
    # E.164 with a "+" is unambiguous; everything else is a guess, and every
    # guess so far has gone the dangerous way. "1000" became 000 (found by the
    # golden test), then "01000" became 000 (found by the 22 Sep audit), then
    # "001000" became 000. Each fix was one digit narrower than the last, so
    # this one stops guessing altogether.
    #
    # Nothing is lost that anyone dials: 911, 0911 and 00911 all still match,
    # because the trunk and international prefixes come off on their own
    # without any country code being assumed.
    international = raw.startswith("+")
    seen = {start}
    frontier = [(start, international)]
    for _ in range(2):
        nxt = []
        for cur, allow_cc in frontier:
            for stripped, next_allow in _strip_one_prefix(cur, allow_cc):
                if stripped and stripped not in seen:
                    seen.add(stripped)
                    nxt.append((stripped, next_allow))
        if not nxt:
            break
        frontier = nxt
    return [c for c in seen if SHORT_DIAL_MIN <= len(c) <= SHORT_DIAL_MAX]


def may_be_emergency_shape(value):
    """Short enough to be an emergency number. A shape test, not membership."""
    return bool(short_dial_forms(value))


def load_emergency_numbers(reader, logger=None, now=None):
    """The emergency list, cached, falling back to the built-in one.

    `reader` is a callable returning a list of (iso2, number, label). Any
    exception, or an empty result, means the built-in list is used and a
    warning is logged ONCE - the state of the platform, not an event.
    """
    global _emergency_cache, _emergency_time, _emergency_is_fallback, _emergency_warned
    clock = now or time.time
    if _emergency_cache is not None and (clock() - _emergency_time) < EMERGENCY_CACHE_SECONDS:
        return _emergency_cache

    rows = None
    reason = "no rows"
    try:
        rows = reader() if reader else None
    except Exception as exc:  # noqa: BLE001 - every failure is the same failure here
        reason = str(exc)
        rows = None

    if not rows:
        if logger and not _emergency_warned:
            _emergency_warned = True
            logger("warn", "emergency list unavailable, using the built-in list",
                   reason=reason, count=len(FALLBACK_EMERGENCY))
        rows = FALLBACK_EMERGENCY
        _emergency_is_fallback = True
        # Retry soon rather than holding a failure for the full window, so a
        # table that appears mid-deploy is picked up.
        _emergency_time = clock() - EMERGENCY_CACHE_SECONDS + 30
    else:
        _emergency_is_fallback = False
        _emergency_time = clock()

    index = {}
    for iso, num, label in rows:
        key = digits(num)
        if key and key not in index:
            index[key] = (iso, key, label)
    _emergency_cache = index
    return index


def reset_emergency_cache():
    """For tests and for a deliberate reload."""
    global _emergency_cache, _emergency_time, _emergency_is_fallback, _emergency_warned
    _emergency_cache = None
    _emergency_time = 0.0
    _emergency_is_fallback = True
    _emergency_warned = False


def using_fallback_list():
    return _emergency_is_fallback


def match_emergency(dest, index):
    """The emergency row this destination is, or None.

    Country is deliberately ignored. Guessing the caller's country wrong would
    refuse an emergency call, so the match is against every number in the list.
    Matching is exact against a short form, so a real number that merely
    contains 911 can never match.
    """
    for form in short_dial_forms(dest):
        row = index.get(form)
        if row:
            return row
    return None


# --- the decision ----------------------------------------------------------

ACTIVE = "ACTIVE"
RESTRICTED = "RESTRICTED"
SUSPENDED = "SUSPENDED"
CANCELLED = "CANCELLED"

REASON_SUSPENDED = "ACCOUNT_SUSPENDED"
REASON_RESTRICTED = "ACCOUNT_RESTRICTED"
REASON_NO_BALANCE = "INSUFFICIENT_BALANCE"

CLASS_EMERGENCY = "emergency"
CLASS_INTERNAL = "internal"
CLASS_FREE = "free"
CLASS_CHARGEABLE = "chargeable"

MODE_OFF = "off"
MODE_SHADOW = "shadow"
MODE_ENFORCE = "enforce"


def admission_mode(env=None):
    """off | shadow | enforce. Default shadow.

    Shadow logs what it WOULD refuse and changes nothing, so a week of logs can
    be read before anything is refused - the same discipline the usage meter
    uses. Anything unrecognised reads as shadow, never as enforce.
    """
    raw = (env or os.environ).get("ADMISSION_MODE", MODE_SHADOW)
    value = str(raw or "").strip().lower()
    if value in (MODE_OFF, MODE_ENFORCE):
        return value
    return MODE_SHADOW


def parse_service_status(raw):
    """A stored service status. Anything unreadable, including the empty string
    a missing column produces, is ACTIVE: the column is added before the code
    that reads it, so its absence must not stop calls."""
    value = str(raw or "").strip().upper()
    if value in (RESTRICTED, SUSPENDED, CANCELLED):
        return value
    return ACTIVE


def decide(emergency=False, internal=False, status=ACTIVE, plan_covered=False,
           rates_refusal=None, rates_reachable=True):
    """The answer, as (allowed, reason, destination_class).

    `rates_refusal` is whatever call-manager-api said, or None. That service is
    the single source of truth for the wallet; this function never compares a
    balance itself, because two answers from two figures is how a platform ends
    up refusing calls it meant to allow.
    """
    if emergency:
        return True, None, CLASS_EMERGENCY

    if internal:
        # An extension-to-extension call costs nothing and leaves no carrier,
        # so the wallet and RESTRICTED never touch it. CANCELLED is the end of
        # the service, so it refuses everything except emergency.
        if status == CANCELLED:
            return False, REASON_SUSPENDED, CLASS_INTERNAL
        return True, None, CLASS_INTERNAL

    if status in (SUSPENDED, CANCELLED):
        klass = CLASS_FREE if plan_covered else CLASS_CHARGEABLE
        return False, REASON_SUSPENDED, klass

    klass = CLASS_FREE if plan_covered else CLASS_CHARGEABLE

    if status == RESTRICTED and klass == CLASS_CHARGEABLE:
        return False, REASON_RESTRICTED, klass

    if rates_refusal:
        return False, rates_refusal, klass

    if not rates_reachable:
        # Fail open, deliberately. See the module docstring.
        return True, None, klass

    return True, None, klass


# --- talking to the rates service ------------------------------------------

RATES_TIMEOUT_SECONDS = 2.0


def ask_rates(rates_url, number, company_uuid, plan_uuid="", domain="",
              caller_id="", call_uuid="", sip_call_id="", timeout=None,
              opener=None):
    """Ask call-manager-api about this call.

    Returns (reply_dict, reachable). `reachable` is False for every kind of
    failure - refused connection, timeout, unreadable body - and the caller
    treats that as "carry on as today".

    A 406 is not a failure: it is the service refusing the call, and the reason
    is in the body.
    """
    if not rates_url:
        return None, False
    body = urllib.parse.urlencode({
        "type": "number",
        "number": digits(number),
        "domain": domain or "",
        "planUuid": plan_uuid or "",
        "companyUuid": company_uuid or "",
        "callerId": caller_id or "",
        "callUuid": call_uuid or "",
        "sipCallId": sip_call_id or "",
        "context": "number",
    }).encode()
    req = urllib.request.Request(
        rates_url, data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded",
                 "Accept": "application/json"})
    send = opener or urllib.request.urlopen
    try:
        with send(req, timeout=timeout or RATES_TIMEOUT_SECONDS) as resp:
            return json.loads(resp.read().decode() or "{}"), True
    except urllib.error.HTTPError as exc:
        if exc.code == 406:
            try:
                return json.loads(exc.read().decode() or "{}"), True
            except Exception:  # noqa: BLE001
                return None, True
        return None, False
    except Exception:  # noqa: BLE001 - every other failure means "carry on"
        return None, False


def refusal_from_reply(reply):
    """The refusal reason in a rates reply, or None.

    Only the three service-state reasons are acted on here. NO_RATE and the
    rest are the rates service's existing vocabulary and this router has never
    refused on them; starting now would be a behaviour change nobody asked for.
    """
    if not reply or reply.get("success"):
        return None
    if reply.get("emergency"):
        return None
    message = str(reply.get("message") or "")
    if message in (REASON_SUSPENDED, REASON_RESTRICTED, REASON_NO_BALANCE):
        return message
    return None


def plan_covered_from_reply(reply):
    if not reply:
        return False
    plan = reply.get("plan") or {}
    return bool(plan.get("allowed_countries_flag"))


# --- reading the company's service status directly -------------------------

_status_cache = {}
_status_time = {}
STATUS_CACHE_SECONDS = 60
_status_column_present = None


def service_status(query, company_uuid, logger=None, now=None):
    """companies.service_status, read straight from the database.

    Read here as well as at the rates service on purpose: a suspended company
    must stay refused even while the rates service is unreachable, which is the
    one direction the fail-open rule above must not be allowed to open.

    `query` is a callable taking (sql, args) and returning one row or None.
    An absent column, or any error, reads as ACTIVE.
    """
    global _status_column_present
    clock = now or time.time
    key = str(company_uuid or "")
    if not key:
        return ACTIVE
    if key in _status_cache and (clock() - _status_time.get(key, 0)) < STATUS_CACHE_SECONDS:
        return _status_cache[key]

    if _status_column_present is False:
        return ACTIVE

    status = ACTIVE
    try:
        row = query("SELECT service_status FROM companies WHERE uuid = %s", (key,))
        if _status_column_present is None:
            _status_column_present = True
            if logger:
                logger("info", "companies.service_status found, service state is enforced")
        if row:
            status = parse_service_status(
                row.get("service_status") if isinstance(row, dict) else row[0])
    except Exception as exc:  # noqa: BLE001
        if _status_column_present is None:
            _status_column_present = False
            if logger:
                # Logged once. Run the column migration first; until then every
                # company reads as ACTIVE and nothing is refused.
                logger("warn", "companies.service_status unreadable, every company reads as ACTIVE",
                       reason=str(exc))
        return ACTIVE

    _status_cache[key] = status
    _status_time[key] = clock()
    return status


def reset_status_cache():
    """For tests and for a deliberate reload."""
    global _status_cache, _status_time, _status_column_present
    _status_cache = {}
    _status_time = {}
    _status_column_present = None


# --- the actions the router emits ------------------------------------------

def refusal_actions(reason):
    """A refused outbound call. Same shape the router already uses for its
    country and high-risk refusals: a marker variable and a rejection cause.

    No prompt is played. This installation ships no sound files, and a playback
    that cannot find its audio fails the call in a way that looks like a fault
    rather than a decision - the router's own comment, and it is still true.
    """
    return [
        {"application": "set", "data": "call_blocked=%s" % reason.lower()},
        {"application": "set", "data": "DIALSTATUS=%s" % reason},
        {"application": "set", "data": "call_failure_reason=%s" % reason},
        {"application": "hangup", "data": "CALL_REJECTED"},
    ]


def emergency_bridge_actions(gateway, dest, caller_id, caller_name, domain,
                             company_uuid, label=""):
    """The route for an emergency call, when there is somewhere to send it.

    Not rated and not counted: no billing headers, no plan, no rate. The
    caller's own number travels intact, because on a real emergency network
    that number is how the caller is found.
    """
    number = digits(dest)
    return [
        {"application": "set", "data": "emergency_call=true"},
        {"application": "set", "data": "outbound_charge_type=EMERGENCY"},
        {"application": "set", "data": "billable=false"},
        {"application": "set", "data": "emergency_number=%s" % number},
        {"application": "set", "data": "emergency_label=%s" % (label or "Emergency")},
        {"application": "set", "data": "company_uuid=%s" % company_uuid},
        {"application": "export", "data": "sip_h_X-Domain=%s" % domain},
        {"application": "export", "data": "sip_h_X-Emergency=Y"},
        {"application": "set", "data": "effective_caller_id_name=%s" % caller_name},
        {"application": "set", "data": "effective_caller_id_number=%s" % caller_id},
        {"application": "set", "data": "hangup_after_bridge=true"},
        {"application": "sched_hangup", "data": "+14400 ALLOTTED_TIMEOUT"},
        {"application": "bridge", "data": emergency_dialstring(gateway, number, caller_id)},
    ]


def emergency_dialstring(gateway, number, caller_id):
    """One leg to the configured emergency gateway.

    `gateway` is whatever EMERGENCY_GATEWAY says: a sofia gateway name, or a
    host to send to. Both spellings are accepted because no such gateway exists
    on this platform yet and the shape it will take is not ours to guess.
    """
    gw = str(gateway or "").strip()
    variables = ("{sip_h_X-Emergency=Y,leg_timeout=90,"
                 "absolute_codec_string='PCMA,PCMU',rtcp_mux=false,"
                 "origination_caller_id_number=%s}" % caller_id)
    if gw.startswith("sofia/"):
        return variables + "%s/%s" % (gw.rstrip("/"), number)
    if "/" in gw:
        return variables + "%s/%s" % (gw.rstrip("/"), number)
    if "@" in gw or "." in gw or ":" in gw:
        return variables + "sofia/external-carrier/%s@%s" % (number, gw)
    return variables + "sofia/gateway/%s/%s" % (gw, number)


def emergency_unroutable_actions(dest, company_uuid, caller_ext):
    """An emergency call this platform cannot place.

    It is said out loud. The alternative - the NO_ROUTE_DESTINATION this router
    returns today - is a silent refusal that looks like a wrong number, and an
    emergency call that goes nowhere must never look like a wrong number.
    """
    return [
        {"application": "set", "data": "emergency_call=true"},
        {"application": "set", "data": "DIALSTATUS=EMERGENCY_UNROUTABLE"},
        {"application": "set", "data": "call_failure_reason=EMERGENCY_UNROUTABLE"},
        {"application": "set", "data": "emergency_number=%s" % digits(dest)},
        {"application": "log",
         "data": "CRIT EMERGENCY_UNROUTABLE company=%s extension=%s dialled=%s "
                 "no emergency gateway is configured on this platform"
                 % (company_uuid, caller_ext, digits(dest))},
        {"application": "hangup", "data": "NETWORK_OUT_OF_ORDER"},
    ]


def emergency_gateway(env=None):
    """The gateway emergency calls are sent to, or None.

    There is none today. Section 2 of the handover says why, and says plainly
    that until one exists this platform cannot call the emergency services.
    """
    value = str((env or os.environ).get("EMERGENCY_GATEWAY", "") or "").strip()
    return value or None
