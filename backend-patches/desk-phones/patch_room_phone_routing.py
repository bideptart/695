"""Make a room phone reachable.

A room phone is a desk phone with no owner and an extension of its own. It
could be added, provisioned and registered, and then nobody could ring it: the
router resolves an internal extension to a person, a menu, a group or a queue,
and a room phone is none of those, so dialling it got the wrong-number
treatment. Proven 8 Sep 2026.

Two paths need it: a colleague dialling the extension from inside, and a
number pointed at that extension from outside. The bridge is the bare
`user/<ext>@domain`, which the directory expands to every handset registered
for that extension.

A room phone has no voicemail and no after-ring rules of its own - it is a
handset in a room, not a person - so an unanswered call simply ends.
"""
p = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
s = open(p).read()


def swap(old, new, count=1):
    global s
    n = s.count(old)
    assert n == count, "anchor found %d times, wanted %d:\n%s" % (n, count, old[:160])
    s = s.replace(old, new)


# 1. the lookup, next to the menu/group one it complements
swap('''def internal_target_by_extension(db_name, extension):''',
'''_room_phone_cache = {}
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
            """, (company_uuid, extension, extension + "\\\\_p%"))
            row = cur.fetchone()
        if row:
            name = str(row.get("label") or row.get("model") or extension)
    except Exception as e:
        log("warn", "room phone lookup failed: %s" % e, extension=extension, company=company_uuid)
        return None
    _room_phone_cache[key] = name
    _room_phone_cache_time[key] = now
    return name


def internal_target_by_extension(db_name, extension):''')

# 2. a colleague dialling the room extension
swap('''    # A short internal number that matches nobody is a wrong number, not a call
    # somebody meant to pay for. Without this it falls through to the carrier,''',
'''    # A room phone: a handset in a meeting room or a reception with an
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
                {"application": "bridge",
                 "data": f"[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus]user/{dest_clean}@{domain}"},
            ]
            return build_internal_xml(context, f"room-{dest_clean}", actions)

    # A short internal number that matches nobody is a wrong number, not a call
    # somebody meant to pay for. Without this it falls through to the carrier,''')

# 3. a number pointed at a room extension: no browser leg, no voicemail
swap('''            {"application": "bridge", "data": (person_bridge if person_bridge and person_bridge_ext == target_ext else None) or f"[suppress_cng=true]user/{target_ext}_web@{domain},[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus]user/{target_ext}@{domain}"},
        ] + after_ring''',
'''            {"application": "bridge", "data": (person_bridge if person_bridge and person_bridge_ext == target_ext else None)
                or (f"[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus]user/{target_ext}@{domain}"
                    if room_phone_by_extension(company_uuid, target_ext)
                    else f"[suppress_cng=true]user/{target_ext}_web@{domain},[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus]user/{target_ext}@{domain}")},
        ] + after_ring''')

open(p, "w").write(s)
print("room phone routing patched: 3 anchors")
