#!/usr/bin/env python3
"""Stop answering the caller before anybody has been rung.

WHAT THE OWNER SAW (19 Sep 2026)
  Six test calls from Unified Testing 3 to +18328476880, a number belonging to
  a different tenant (Unified Testing 67). Every one of them:

      answer()                                        <- the caller is answered
      playback(mcm-default-welcome-davis-male-gb.mp3)  <- a greeting plays
      bridge(user/1000_web@<domain>,<desk legs>)       <- only NOW look for a person
      Cannot create outgoing channel ... USER_NOT_REGISTERED
      ~30 s of dead air (call_timeout=30)
      that tenant's voicemail

  Reported as "the calls are being forwarded to somewhere else" - which is what
  it sounds like: a stranger's greeting, then a stranger's voicemail.

WHY THE GREETING PLAYED AT ALL
  That number's own Media settings have the welcome greeting switched OFF:

      did_numbers.forward_call_actions.media
        = {"welcome":{"enabled":false,"value":""},
           "hold":{"enabled":false,"value":""},
           "voicemail":{"enabled":true,"value":""}}

  call_audio_actions() never reads it. It takes its slots only from the
  company/person greeting records via greeting_file_for(), so the tenant's
  default welcome file plays whatever the number says.

WHY THAT IS MORE THAN A COSMETIC BUG
  The welcome is the ONLY slot in call_audio_actions that carries an `answer`.
  ring_tone and on_hold_music are plain `set`s. So an unwanted welcome does not
  merely add audio - it ANSWERS THE CALL before the bridge:

    * the caller is billed from that moment, for ringing
    * the CDR reads as answered even when nobody ever picks up, so answer-rate
      and missed-call reporting are wrong for every such number
    * media is up on the caller's channel before the bridge runs

  The existing comment in the function already concedes the mechanism:
  "transfer_ringback is what plays once the caller has been answered (a welcome
  message does that)".

THIS PATCH
  Honours the number's own flag, and nothing else:

    1. welcome_greeting_disabled(did_media) - a reader, deliberately strict
    2. call_audio_actions(..., did_media=None) - skips ONLY the welcome slot
       when that number has explicitly switched it off
    3. both call sites in build_inbound_dialplan pass forward_actions["media"]

  ring_tone and on_hold_music are untouched. `hold.enabled` is NOT acted on
  here even though it is equally ignored today - changing hold music is a
  separate, audible change and belongs in its own patch with its own approval.

WHAT A CALLER HEARS AFTERWARDS, WHEN THE FLAG IS OFF
  Ringing, not silence. The ring_tone slot has already set ringback and
  instant_ringback=true, which is early media and needs no answer. The call is
  then answered by whoever picks up - or by the voicemail branch, which calls
  answer() itself. Verified in the same log: the voicemail path emits its own
  answer() before its prompt.

  Recording is unaffected: recording_actions() uses `pre_answer` for inbound,
  not `answer`, so it works in early media.

BACKWARD COMPATIBLE BY CONSTRUCTION
  Disabled means "the media.welcome block exists AND its enabled key is
  explicitly falsy". A number with no media block, no welcome block, or no
  enabled key is NOT disabled and behaves exactly as it does today. Of the
  numbers on the platform most have never had these settings saved, so this
  changes nothing for them.

USAGE
  python3 patch_welcome_greeting_did_flag.py <copy of dialplan_service.py> [--apply]
"""
import hashlib
import shutil
import sys
import time

READER = '''def welcome_greeting_disabled(did_media):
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


'''

OLD_SIG = "def call_audio_actions(db_name, company_uuid, extension):"
NEW_SIG = "def call_audio_actions(db_name, company_uuid, extension, did_media=None):"

OLD_DOC_TAIL = '''    never silence in place of ringing."""
    sets, welcome = [], []
    for slot in ("ring_tone", "on_hold_music", "welcome_greeting"):
        try:
'''

NEW_DOC_TAIL = '''    never silence in place of ringing.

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
'''

CALL_SITES = [
    ("call_audio_actions(db_name, company_uuid, target_ext)",
     "call_audio_actions(db_name, company_uuid, target_ext, did_media=forward_actions.get(\"media\"))"),
    ("call_audio_actions(db_name, company_uuid, None)",
     "call_audio_actions(db_name, company_uuid, None, did_media=forward_actions.get(\"media\"))"),
]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply = "--apply" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__)
        return 2
    target = args[0]

    with open(target) as fh:
        text = fh.read()

    print("md5 before: %s" % hashlib.md5(text.encode()).hexdigest())

    if "def welcome_greeting_disabled(" in text:
        print("already applied: welcome_greeting_disabled is already defined")
        return 0

    # --- anchors must be present, and unique -------------------------------
    if text.count(OLD_SIG) != 1:
        print("REFUSING: expected call_audio_actions defined exactly once, found %d"
              % text.count(OLD_SIG))
        return 1
    if text.count(OLD_DOC_TAIL) != 1:
        print("REFUSING: the docstring/loop head is not the shape this patch was "
              "written against - the function has been edited since. Re-read it.")
        return 1
    for old, _new in CALL_SITES:
        if text.count(old) != 1:
            print("REFUSING: call site %r appears %d times, expected 1"
                  % (old, text.count(old)))
            return 1

    patched = text
    # the reader goes immediately above the function that uses it
    patched = patched.replace(OLD_SIG, READER + NEW_SIG, 1)
    patched = patched.replace(OLD_DOC_TAIL, NEW_DOC_TAIL, 1)
    for old, new in CALL_SITES:
        patched = patched.replace(old, new, 1)

    # --- post-conditions ---------------------------------------------------
    if patched.count("def welcome_greeting_disabled(") != 1:
        print("REFUSING: the reader is not defined exactly once")
        return 1
    if patched.count(NEW_SIG) != 1:
        print("REFUSING: the new signature is not present exactly once")
        return 1
    if patched.count("did_media=forward_actions.get(\"media\")") != 2:
        print("REFUSING: expected both call sites to pass the number's media block, found %d"
              % patched.count("did_media=forward_actions.get(\"media\")"))
        return 1
    # the two slots we promised not to touch
    for keep in ('"ringback=%s" % path', '"hold_music=%s" % path',
                 '"instant_ringback=true"'):
        if patched.count(keep) != text.count(keep):
            print("REFUSING: %s was disturbed - ring_tone/hold must be untouched" % keep)
            return 1
    # the welcome must still be able to play when the flag is not set
    if patched.count('{"application": "answer", "data": ""},\n                    {"application": "playback", "data": path},') != 1:
        print("REFUSING: the welcome answer+playback pair is no longer intact")
        return 1

    try:
        compile(patched, target, "exec")
    except SyntaxError as e:
        print("REFUSING: the patched file does not parse: %s" % e)
        return 1

    grew = len(patched) - len(text)
    print("patch adds %d bytes; md5 after: %s"
          % (grew, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then: systemctl restart fs-xml-api")
        return 0

    backup = "%s.bak-welcomeflag-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    with open(target, "w") as fh:
        fh.write(patched)
    print("backed up to %s" % backup)
    print("installed. NOW: systemctl restart fs-xml-api")
    return 0


if __name__ == "__main__":
    sys.exit(main())
