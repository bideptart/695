# The company's caller-ID name, and a number's override of it.
#
# WHAT IS ALREADY ON THE SWITCH
#
# dialplan_service.py already has a LOCATION caller-ID rule:
# site_caller_id_rule() reads sites.caller_id_type and sites.caller_id_name, and
# site_caller_id_actions() turns CUSTOM into effective_caller_id_name, MAIN into
# the company's main number and BLANK into a privacy request. That works and is
# not touched here.
#
# WHAT C12 ADDS
#
# The two ends that rule sits between:
#   did_numbers.caller_id_name   the number's own name   -- wins
#   companies.caller_id_name     the company default     -- otherwise
# Neither set means the call goes out exactly as it does today.
#
# PRECEDENCE AGAINST THE LOCATION RULE
#
# A location that says CUSTOM or BLANK has given an explicit instruction about
# this office's calls and it keeps winning. The new names fill the case where
# the location says nothing, which is every location on 181 today. So the
# caller applies this AFTER site_caller_id_actions and only when that returned
# no name. MAIN is a rule about the NUMBER, not the name, so a name may still
# be applied on top of it.
#
# NOTHING HERE MAY RAISE. A company whose outbound calls stopped because a name
# lookup failed would be a far worse failure than a missing name. Every lookup
# returns None on any error and the call goes out as it does today.
#
# This file is imported by dialplan_service.py. It is also importable on its own
# with no database, which is what tests/test_resolver.py does.

import re

# sites.caller_id_name is VARCHAR(15); the two new columns match it.
CALLER_ID_NAME_MAX = 15

# The same set as src/lib/caller-id-name.ts in the frontend. `&` is not in it:
# _caller_id_text() in dialplan_service.py strips < > & " on the way into the
# dialplan XML, so a name containing one would be shown as saved and sent as
# something else.
_ALLOWED = re.compile(r"^[A-Za-z0-9 .,'()+\-]+$")

# Cached per company and per number: this sits on the critical path of every
# outbound call, exactly like the location rule beside it.
CALLER_ID_NAME_CACHE_SECONDS = 60
_company_name_cache = {}
_company_name_time = {}
_number_name_cache = {}
_number_name_time = {}


def normalise_caller_id_name(value):
    """Trim and collapse runs of space. Anything unusable becomes ''."""
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def is_usable_caller_id_name(value):
    """A name we are willing to send.

    Refused: longer than 15, characters the dialplan would strip, and digits
    only -- a handset shows a digits-only name where a number belongs, so the
    person called sees two numbers and no name.
    """
    name = normalise_caller_id_name(value)
    if not name:
        return False
    if len(name) > CALLER_ID_NAME_MAX:
        return False
    if not _ALLOWED.match(name):
        return False
    if re.match(r"^[0-9]+$", name):
        return False
    return True


def resolve_caller_id_name(number_name, company_name):
    """(name, source). source is "number", "company" or "none".

    "none" means leave the call exactly as it goes out today, and every caller
    has to treat it that way. A name that fails validation is treated as not
    set rather than sent raw: a name written straight into the database must
    not be able to put a stray character into the dialplan XML.
    """
    if is_usable_caller_id_name(number_name):
        return normalise_caller_id_name(number_name), "number"
    if is_usable_caller_id_name(company_name):
        return normalise_caller_id_name(company_name), "company"
    return None, "none"


def caller_id_name_actions(rule, number_name, company_name):
    """What this adds to the outbound dialplan, given the LOCATION rule that
    has already been applied.

    Returns [] -- change nothing -- when:
      * the location rule already set a name (CUSTOM) or withheld caller ID
        entirely (BLANK). An explicit instruction about this office wins.
      * neither the number nor the company has a usable name.

    The action is a plain `set`, in the same shape and the same place as the
    location rule's own, so everything after it -- recording, the bridge --
    sees the final value.
    """
    rule_type = (rule or {}).get("type")
    if rule_type in ("CUSTOM", "BLANK"):
        return []

    name, source = resolve_caller_id_name(number_name, company_name)
    if not name:
        return []

    return [
        {"application": "set", "data": "mcm_caller_id_name_source=%s" % source},
        {"application": "set", "data": "effective_caller_id_name=%s" % name},
    ]


def company_caller_id_name(get_db, log, company_uuid):
    """companies.caller_id_name, cached. None on anything unexpected."""
    if not company_uuid:
        return None
    import time
    now = time.time()
    if company_uuid in _company_name_cache \
            and (now - _company_name_time.get(company_uuid, 0)) < CALLER_ID_NAME_CACHE_SECONDS:
        return _company_name_cache[company_uuid]
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute(
                "SELECT caller_id_name FROM companies WHERE uuid = %s LIMIT 1",
                (company_uuid,))
            row = cur.fetchone()
    except Exception as e:
        # Not cached: the next call tries again, and until then the call goes
        # out as it does today.
        log("error", "company caller-id name lookup failed, leaving the name as it is: %s" % e,
            company=company_uuid)
        return None
    name = normalise_caller_id_name((row or {}).get("caller_id_name")) or None
    _company_name_cache[company_uuid] = name
    _company_name_time[company_uuid] = now
    return name


def number_caller_id_name(get_db, log, company_uuid, number):
    """did_numbers.caller_id_name for the number the call goes out on.

    The company is part of the WHERE so a caller ID that is not this company's
    number cannot pull another company's name.
    """
    if not company_uuid or not number:
        return None
    import time
    digits = re.sub(r"\D", "", str(number))
    if not digits:
        return None
    key = "%s:%s" % (company_uuid, digits)
    now = time.time()
    if key in _number_name_cache and (now - _number_name_time.get(key, 0)) < CALLER_ID_NAME_CACHE_SECONDS:
        return _number_name_cache[key]
    try:
        conn = get_db()
        with conn.cursor() as cur:
            # did_numbers keeps numbers in E.164 with the plus; a caller ID
            # arriving without one must still match, exactly as the
            # display-number rule does it.
            cur.execute(
                "SELECT caller_id_name FROM did_numbers "
                "WHERE company_uuid = %s AND did_number IN (%s, %s) "
                "AND deleted_at IS NULL LIMIT 1",
                (company_uuid, "+" + digits, digits))
            row = cur.fetchone()
    except Exception as e:
        log("error", "number caller-id name lookup failed, leaving the name as it is: %s" % e,
            company=company_uuid, number=digits)
        return None
    name = normalise_caller_id_name((row or {}).get("caller_id_name")) or None
    _number_name_cache[key] = name
    _number_name_time[key] = now
    return name
