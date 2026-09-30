#!/usr/bin/env python3
"""Company > Greetings reach the switch (and each person's own Greetings tab).

Anchored, idempotent patch of the LIVE /opt/fs-xml-api-1.2.5/dialplan_service.py
(the Python dialplan has no repo; its history is .bak- files). Dry run by default.

Company > Greetings stored four recordings that no call ever played, and each
person's Greetings tab stored the same four of which only voicemail was read.
Resolved here, person first, company second, all through company_section():

    welcome_greeting  answer + play before ringing a person or a group
    ring_tone         ringback / transfer_ringback while they ring
    on_hold_music     hold_music on the caller's channel
    voicemail         played before the beep when the person has no greeting
                      of their own (or the company has locked the slot)

The person's own choice wins; the company's applies where the person has
none, or always when the company row says locked. Both stored shapes are
read: value as the filename, or value as {label, value}. A recording that
cannot be fetched is skipped on its own - never silence in place of ringing.

Also defines company_db_name(company_uuid), which
patch_voicemail_length_and_notice.py (Policies, another agent) relies on.

    python3 patch_company_greetings.py            # dry run
    python3 patch_company_greetings.py --apply    # backup + write
    FILE=/path/to/copy python3 ...                 # another file
"""
import hashlib, os, shutil, sys, time

FILE = os.environ.get("FILE", "/opt/fs-xml-api-1.2.5/dialplan_service.py")

HELPERS = '''# ---------------------------------------------------------------------------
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


def call_audio_actions(db_name, company_uuid, extension):
    """Welcome message, ringback and hold music for a call about to ring a
    person (extension) or a group (extension None: company greetings only).
    The sets come first and the welcome last, so the recording is answered
    and played once everything the bridge needs is on the channel. Each slot
    fails on its own: a recording that cannot be fetched is logged and skipped,
    never silence in place of ringing."""
    sets, welcome = [], []
    for slot in ("ring_tone", "on_hold_music", "welcome_greeting"):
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


'''

REPLACEMENTS = [
    (
        "helpers before recording_actions",
        'def recording_actions(company_uuid, direction="inbound"):\n',
        HELPERS + 'def recording_actions(company_uuid, direction="inbound"):\n',
    ),
    (
        "voicemail greeting falls back to the company's",
        '''    try:
        record = person_record(company_uuid, extension)
        greetings = _person_dict(record.get("greetings")) if isinstance(record, dict) else {}
        block = None
        for key in ("voicemail", "voicemail_greeting", "vm"):
            candidate = _person_dict(greetings.get(key))
            if candidate:
                block = candidate
                break
        if not block or not block.get("enabled"):
            return stock_voicemail_greeting_actions(company_uuid, extension)
        name = safe_name(block.get("value"))
        if not name:
            return stock_voicemail_greeting_actions(company_uuid, extension)
''',
        '''    try:
        # The person's own recording, else the company's (Company > Greetings >
        # Voicemail message), else the stock prompt. greeting_file_for holds
        # the rule, including a company row marked locked.
        name, source = greeting_file_for(company_db_name(company_uuid), company_uuid, extension, "voicemail")
        if not name:
            return stock_voicemail_greeting_actions(company_uuid, extension)
''',
    ),
    (
        "voicemail greeting log names the source",
        '''        log("info", "person rule applied", rule="voicemail greeting", extension=extension, file=name)
''',
        '''        log("info", "person rule applied", rule="voicemail greeting", extension=extension, file=name, source=source)
''',
    ),
    (
        "greetings on a call to a person",
        '''        ] + (recording_actions(company_uuid) if should_record(recording_mode, "inbound") else []) + (ondemand_actions(company_uuid, "peer") if company_on_demand_enabled(db_name) else []) + [
            {"application": "bridge", "data": (person_bridge if person_bridge and person_bridge_ext == target_ext else None)
''',
        '''        ] + call_audio_actions(db_name, company_uuid, target_ext) + (recording_actions(company_uuid) if should_record(recording_mode, "inbound") else []) + (ondemand_actions(company_uuid, "peer") if company_on_demand_enabled(db_name) else []) + [
            {"application": "bridge", "data": (person_bridge if person_bridge and person_bridge_ext == target_ext else None)
''',
    ),
    (
        "greetings on a call to a group",
        '''        ] + (recording_actions(company_uuid) if should_record(recording_mode, "inbound") else []) + (
            ondemand_actions(company_uuid, "peer") if company_on_demand_enabled(db_name) else []
        ) + [
            {"application": "bridge", "data": target},
''',
        '''        ] + call_audio_actions(db_name, company_uuid, None) + (recording_actions(company_uuid) if should_record(recording_mode, "inbound") else []) + (
            ondemand_actions(company_uuid, "peer") if company_on_demand_enabled(db_name) else []
        ) + [
            {"application": "bridge", "data": target},
''',
    ),
]

def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def main():
    apply_it = "--apply" in sys.argv
    src = open(FILE, encoding="utf-8").read()
    out = src
    print("file :", FILE)
    print("md5  :", md5(FILE))
    ok = True
    for label, old, new in REPLACEMENTS:
        if new in out:
            print("  [skip] %-46s already applied" % label)
            continue
        n = out.count(old)
        if n != 1:
            print("  [FAIL] %-46s anchor found %d times, expected 1" % (label, n))
            ok = False
            continue
        out = out.replace(old, new)
        print("  [ ok ] %-46s" % label)
    if not ok:
        sys.exit("ANCHORS DID NOT MATCH - nothing written.")
    print("size change: %+d bytes" % (len(out) - len(src)))
    if out == src:
        print("nothing to do")
        return
    compile(out, FILE, "exec")
    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply.")
        return
    bak = "%s.bak-company-greetings-%s" % (FILE, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(FILE, bak)
    open(FILE, "w", encoding="utf-8").write(out)
    print("backup:", bak)
    print("md5 now:", md5(FILE))
    print("Now: systemctl restart fs-xml-api")


if __name__ == "__main__":
    main()
