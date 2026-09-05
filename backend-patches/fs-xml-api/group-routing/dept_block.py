

_department_cache = {}
_department_cache_time = {}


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
                "SELECT name, extension, members, forward_call_actions "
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
        "extensions": extensions,
        "timeout": timeout,
        # Only the destinations person_after_ring_actions can actually build.
        # Anything else is dropped here rather than emitted as a dead action.
        "failover": ({"type": failover_type, "value": failover_value}
                     if failover_type in ("VOICEMAIL", "EXTENSION", "HANGUP") and
                     (failover_value or failover_type == "HANGUP") else None),
        "strategy": str(settings.get("ring_strategy") or "ring_all").strip().lower(),
    }

    _department_cache[key] = record
    _department_cache_time[key] = now
    return record


def department_bridge_target(extensions, domain, strategy):
    """The bridge string that rings a group's members.

    Each member is reached on both their browser phone and their desk phone at
    once, which is what a single extension already does. How the MEMBERS are
    ordered against each other is the group's ring strategy: "ring_all" rings
    everybody together (","), and every other strategy the screen offers rings
    them one after another ("|"), which is the closest this switch can get to
    "longest idle" or "round robin" without a queue behind it.
    """
    if not extensions:
        return ""
    per_member = [f"user/{ext}_web@{domain},user/{ext}@{domain}" for ext in extensions]
    separator = "," if strategy in ("", "ring_all", "simultaneous") else "|"
    return separator.join(per_member)
