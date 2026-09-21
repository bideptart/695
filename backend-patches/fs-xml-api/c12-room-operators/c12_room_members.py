# A room handset as a member of a department, on the switch side.
#
# WHAT ALREADY WORKS, AND HOW THAT WAS ESTABLISHED
#
# Read on 181 from /opt/fs-xml-api-1.2.5/dialplan_service.py, 21 Sep 2026:
#   department_bridge_target (line 3213 on 21 Sep 2026; anchored by text, never by line) builds one leg per member EXTENSION
#     through person_bridge_legs.
#   person_bridge_legs (line 4117 on 21 Sep 2026) = "user/<ext>_web@<domain>" plus desk_legs.
#   desk_logins (line 4050 on 21 Sep 2026) selects sip_devices on
#     "sip_username = <ext> OR sip_username LIKE <ext>\_p%".
# A room phone's SIP login is exactly "<ext>_p<n>" (default-api
# src/lib/sipDeviceLogic.ts). So a room's extension placed in a group's member
# list ALREADY produces a leg that the handset registers and answers. The ring
# path needs no new concept.
#
# WHAT IS WRONG WITH IT AS IT STANDS
#
# person_bridge_legs always adds "user/<ext>_web@<domain>" first. That is the
# browser leg of a PERSON. A room has no browser and nobody behind it, so that
# leg can never be answered. Two costs: every group call to a room carries a
# leg that fails, and -- the reason this is worth a patch rather than a shrug --
# desk_legs' own docstring records that an unanswerable user/ leg inside a
# multi-leg bridge forks the bridge and cuts the fan-out to its first element.
# That was proved on this switch on 19 Sep 2026.
#
# WHAT THIS ADDS
#
# One decision: does this extension belong to a PERSON? If it does, nothing
# changes at all -- person_bridge_legs is called exactly as before. If it does
# not, and a handset is registered under it, the member gets its desk legs only.
#
# NOTHING HERE MAY RAISE. A lookup failure returns "it is a person", which is
# today's behaviour, so the worst case of a broken database is the ring path we
# already have.

import time

MEMBER_KIND_CACHE_SECONDS = 60
_kind_cache = {}
_kind_time = {}


def member_is_person(get_db, log, company_uuid, extension):
    """True when a person holds this extension.

    True is the safe answer and is what every failure returns: it produces the
    leg list the switch builds today.
    """
    if not company_uuid or not extension:
        return True
    key = "%s:%s" % (company_uuid, extension)
    now = time.time()
    if key in _kind_cache and (now - _kind_time.get(key, 0)) < MEMBER_KIND_CACHE_SECONDS:
        return _kind_cache[key]
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute(
                "SELECT uuid FROM users "
                "WHERE company_uuid = %s AND extension = %s AND deleted_at IS NULL LIMIT 1",
                (company_uuid, str(extension)))
            row = cur.fetchone()
    except Exception as e:
        log("warn", "member kind lookup failed, ringing it as a person: %s" % e,
            extension=extension, company=company_uuid)
        return True
    is_person = bool(row)
    _kind_cache[key] = is_person
    _kind_time[key] = now
    return is_person


def member_bridge_legs(get_db, log, person_bridge_legs, desk_legs,
                       company_uuid, extension, domain):
    """The legs for one group member, whether that member is a person or a room.

    A person: exactly what person_bridge_legs returns today, unchanged.
    A room:   its handset legs only, with no browser leg that nobody can answer.
    A room with no handset on file: "", so the member contributes no leg rather
    than a leg that cannot ring. The caller drops empty legs.
    """
    if member_is_person(get_db, log, company_uuid, extension):
        return person_bridge_legs(company_uuid, extension, domain)
    legs = desk_legs(company_uuid, extension, domain, alone=False)
    if legs:
        log("info", "room phone ringing with the group", extension=extension, company=company_uuid)
    else:
        log("warn", "a group member is neither a person nor a registered handset, "
                    "nothing to ring", extension=extension, company=company_uuid)
    return legs


def group_member_targets(get_db, log, person_bridge_legs, desk_legs,
                         company_uuid, extensions, domain):
    """Legs for every member, in order, with the unringable ones dropped.

    Dropping them matters: joining an empty string into the bridge with the
    others would leave a stray separator, and FreeSWITCH reads that as an empty
    leg.
    """
    out = []
    for extension in extensions:
        legs = member_bridge_legs(get_db, log, person_bridge_legs, desk_legs,
                                  company_uuid, extension, domain)
        if legs:
            out.append(legs)
    return out
