#!/usr/bin/env python3
"""Company > Policies: voicemail length and the recording notice reach the switch.

Policies agent, 9 Sep 2026. Anchored, idempotent patch of the LIVE
dialplan_service.py. Apply patch_company_greetings.py FIRST: it defines
company_db_name(), which these helpers call (live since 9 Sep 18:20).

  company_policies.voicemail.max_message_minutes
    sent down the channel as vm_max_seconds for save-voicemail.lua
    (see ../freeswitch/patch_vm_max_seconds.py), 1..15 minutes, on all three
    ways into voicemail: a person's after-ring rule, a number pointed at a
    mailbox, and a queue giving up (callcenter-queue.lua reads the same channel).
  company_policies.call_recording.announcement_to_caller
    false skips the "this call is recorded" notice; unset keeps playing it.
  company_policies.call_recording.announcement_file
    the company's own notice (the Policies screen turns the wording into audio
    and files it under <company>/greeting/), fetched through fetch_greeting();
    the stock notice plays when there is none or it cannot be fetched.

    python3 patch_voicemail_length_and_notice.py            # dry run
    python3 patch_voicemail_length_and_notice.py --apply
"""
import hashlib, os, shutil, sys, time

FILE = os.environ.get("FILE", "/opt/fs-xml-api-1.2.5/dialplan_service.py")

HELPERS = '''VM_MAX_MINUTES_MIN = 1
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


def company_recording_notice_actions(company_uuid, direction, stock_notice):
    """The notice actions for recording_actions(): nothing when the company
    turned the notice off, the company's own wording when it recorded one and
    it can be fetched, otherwise the stock file exactly as before."""
    enabled, custom = company_recording_notice(company_uuid)
    if not enabled:
        log("info", "recording notice off by company policy", company=company_uuid)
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
                return [{"application": "export", "data": "execute_on_answer=playback %s" % path}]
            return [{"application": "pre_answer", "data": ""},
                    {"application": "playback", "data": path}]
        log("warn", "company recording notice unavailable, playing the stock one",
            company=company_uuid, file=custom)
    return stock_notice


'''

REPLACEMENTS = [
    (
        "helpers before recording_actions",
        'def recording_actions(company_uuid, direction="inbound"):\n',
        HELPERS + 'def recording_actions(company_uuid, direction="inbound"):\n',
    ),
    (
        "recording notice honours the policy",
        '''        {"application": "lua", "data": FS_SCRIPTS + "start_record.lua"},
    ] + notice
''',
        '''        {"application": "lua", "data": FS_SCRIPTS + "start_record.lua"},
    ] + company_recording_notice_actions(company_uuid, direction, notice)
''',
    ),
    (
        "vm_max_seconds on the after-ring voicemail",
        '''        ] + person_greeting_actions(company_uuid, value) + [
''',
        '''        ] + person_greeting_actions(company_uuid, value) + voicemail_limit_actions(company_uuid) + [
''',
    ),
    (
        "vm_max_seconds on the number's voicemail",
        '''        ] + person_greeting_actions(company_uuid, target_ext) + [
''',
        '''        ] + person_greeting_actions(company_uuid, target_ext) + voicemail_limit_actions(company_uuid) + [
''',
    ),
    (
        "vm_max_seconds on the queue route (queue exit to voicemail)",
        '''        ) + [
            {"application": "lua", "data": FS_SCRIPTS + "callcenter-queue.lua"},
        ]
''',
        '''        ) + voicemail_limit_actions(company_uuid) + [
            {"application": "lua", "data": FS_SCRIPTS + "callcenter-queue.lua"},
        ]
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
    if "def company_db_name(" not in out:
        sys.exit("apply patch_company_greetings.py first (company_db_name is missing).")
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
    bak = "%s.bak-vm-length-notice-%s" % (FILE, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(FILE, bak)
    open(FILE, "w", encoding="utf-8").write(out)
    print("backup:", bak)
    print("md5 now:", md5(FILE))
    print("Now: systemctl restart fs-xml-api")


if __name__ == "__main__":
    main()
