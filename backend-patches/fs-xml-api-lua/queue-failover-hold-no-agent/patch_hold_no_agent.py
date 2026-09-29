#!/usr/bin/env python3
""""Hold callers when no one is on duty" fix (CA-Q39 fault 3) -
callcenter-queue.lua, host 104.131.68.96. TESTED. NOT APPLIED.
NOT AUTHORIZED. Branch only.

THE DEFECT: queue_media.py (the dialplan side) always sends the channel
variable cc_hold_when_no_agent ("1" = hold, "0" = send to failover as soon as
the last person goes off duty - the admin's own screen setting, "Hold callers
when no one is on duty"). callcenter-queue.lua never reads it: `grep -c
cc_hold_when_no_agent` on the live file is 0. Separately, the fs-callcenter
API response (queue_agent_service.py) already returns "on_duty": <count> on
every poll - also never read, discarded alongside queue_exit_destination and
queue_timeout, which ARE read from the same response object right next to it.
A caller enters a queue where every agent is off duty, is held and polled for
the queue's full timeout regardless of what the admin's screen says, and only
then reaches the ordinary timeout exit - the setting has no effect either way
except delaying the SAME exit that would happen anyway.

THE FIX MIRRORS THE EXISTING TIMEOUT BRANCH, IT DOES NOT INVENT A NEW ONE.
Two small reads (mirroring how every other cc_ variable and the sibling
queue_exit_destination/told_timeout fields are already read in this exact
file) and one new check in the poll loop that, on catching the on_duty=0
condition, does exactly what the timeout branch three lines below it already
does: stop_wait_media(), publish_event("member-queue-timeout", ...),
take_queue_exit(). Nothing about failover exit itself is new; only WHEN it
fires changes, and only when the admin explicitly turned off "hold when no
agent" (default stays "hold", the current behaviour, unchanged) - see
`hold_when_no_agent`'s own default below, matching HOLD_NO_AGENT_VARIABLE's
own comment in queue_media.py ("1 = hold... what every queue does today").

WHAT THIS DOES NOT CHANGE: any queue where the admin left "hold" on (the
default), or any queue that has SOME agents on duty even if none happen to be
free right now (agents_on_duty_count > 0), behaves exactly as before -
this only shortcuts the wait for the specific case the setting was built for
and never honoured: nobody on duty at all, and the admin said not to hold for
that.

SECURITY REVIEW: does this change what a caller can reach, or let a call exit
to a destination the tenant did not configure? No on both counts. The
destination is `queue_exit_destination`, the SAME field the existing timeout
branch already uses, already validated by that branch's own logic (only
VOICEMAIL/EXTENSION/IVR act; anything else logs and returns false, unchanged
by this patch). This patch only changes the TIMING of a call to the same
`take_queue_exit()` function every code path already uses; it introduces no
new destination type, no new external input, and no new trust boundary.

RESTART: none. Confirmed (see the voicemail-path patch's own note): no
cache-scripts in lua.conf.xml, re-read from disk on every dialplan invocation.
"""
import hashlib
import glob
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_QUEUE_HOLD_NO_AGENT_V1"
EDITED_FILE = "callcenter-queue.lua"
EXPECTED_PRE = "22cbfa51c5b2fca6c4a9f906a05c0587"

ANCHOR1_OLD = 'local queue_exit_destination = nil\n'
ANCHOR1_NEW = (
    'local queue_exit_destination = nil\n'
    '-- ' + MARKER + ': the fs-callcenter API already returns this every poll\n'
    '-- (data.on_duty); read here so the wait loop can act on it, mirroring how\n'
    '-- queue_exit_destination just above is read from the same response object.\n'
    'local agents_on_duty_count = nil\n'
)

ANCHOR2_OLD = 'local call_timeout = tonumber(session:getVariable("cc_call_timeout")) or 45\n'
ANCHOR2_NEW = (
    'local call_timeout = tonumber(session:getVariable("cc_call_timeout")) or 45\n'
    '-- ' + MARKER + ': queue_media.py always sends this (HOLD_NO_AGENT_VARIABLE,\n'
    '-- "1"=hold/"0"=exit-when-nobody-on-duty); default "1" matches its own comment -\n'
    '-- "what every queue does today" - so an absent variable changes nothing.\n'
    'local hold_when_no_agent = (session:getVariable("cc_hold_when_no_agent") or "1") ~= "0"\n'
)

ANCHOR3_OLD = (
    '  if data.exit and data.exit.type and data.exit.value then\n'
    '    queue_exit_destination = {\n'
    '      type = tostring(data.exit.type),\n'
    '      value = tostring(data.exit.value),\n'
    '    }\n'
    '  end\n'
)
ANCHOR3_NEW = (
    ANCHOR3_OLD +
    '  -- ' + MARKER + ': same response object, same pattern as queue_exit_destination\n'
    '  -- just above - captured here, acted on in the poll loop, not here.\n'
    '  if data.on_duty ~= nil then\n'
    '    agents_on_duty_count = tonumber(data.on_duty)\n'
    '  end\n'
)

ANCHOR4_OLD = (
    '    if agents and #agents > 0 then\n'
    '      stop_wait_media()\n'
    '      return agents, nil\n'
    '    end\n'
    '\n'
    '    -- Sleep for poll_interval before next check\n'
)
ANCHOR4_NEW = (
    '    if agents and #agents > 0 then\n'
    '      stop_wait_media()\n'
    '      return agents, nil\n'
    '    end\n'
    '\n'
    '    -- ' + MARKER + ': the admin turned off "hold when no one is on duty" and\n'
    '    -- the picker itself, not a fallback, says nobody is - the same exit the\n'
    '    -- timeout branch below takes, just not waiting the full queue_timeout for it.\n'
    '    if not hold_when_no_agent and agents_on_duty_count == 0 then\n'
    '      freeswitch.consoleLog("warn", "No one is on duty for [" .. queue_key .. "] and this queue does not hold; taking the queue exit\\n")\n'
    '      stop_wait_media()\n'
    '      publish_event("member-queue-timeout", { wait_time = tostring(elapsed_time) })\n'
    '      if take_queue_exit() then\n'
    '        return nil, "QUEUE_EXIT_TAKEN"\n'
    '      end\n'
    '      return nil, "NO_AGENT_ON_DUTY"\n'
    '    end\n'
    '\n'
    '    -- Sleep for poll_interval before next check\n'
)

EDITS = [(ANCHOR1_OLD, ANCHOR1_NEW), (ANCHOR2_OLD, ANCHOR2_NEW), (ANCHOR3_OLD, ANCHOR3_NEW), (ANCHOR4_OLD, ANCHOR4_NEW)]


def md5(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()


def say(*parts):
    print(" ".join(str(p) for p in parts))


def lua_check(path):
    try:
        done = subprocess.run(["luac", "-p", path], capture_output=True, text=True, timeout=30)
    except FileNotFoundError:
        return False, "luac is not on PATH"
    if done.returncode != 0:
        return False, (done.stderr or done.stdout).strip()[:600]
    return True, "parses"


def do_check(root, accepted_md5s=()):
    path = os.path.join(root, EDITED_FILE)
    if not os.path.isfile(path):
        say("REFUSED", EDITED_FILE, "does not exist under", root)
        return 3
    text = open(path, encoding="utf8").read()
    if MARKER in text:
        say("OK", "ALREADY APPLIED:", EDITED_FILE, "carries", MARKER)
        return 0
    now = md5(path)
    if now != EXPECTED_PRE and now not in accepted_md5s:
        say("REFUSED", EDITED_FILE, "is md5", now, "expected", EXPECTED_PRE,
            "- not the file this patch was written for.")
        say("If this is a KNOWN sibling patch already applied and you want to",
            "chain onto it deliberately, re-run with --accept-md5", now,
            "- this does NOT weaken the anchor-text checks below, only the base-md5 gate.")
        return 3
    if now != EXPECTED_PRE:
        say("NOTE", EDITED_FILE, "is md5", now, "(accepted as a known sibling-patched state, not the pinned base", EXPECTED_PRE + ")")
    for old, _ in EDITS:
        if text.count(old) != 1:
            say("REFUSED", "anchor not found exactly once (found %d):" % text.count(old), old[:60].replace("\n", "\\n"))
            return 3
    say("WOULD EDIT", EDITED_FILE, "md5", now, "(%d edits)" % len(EDITS))
    say("CHECK ONLY: nothing written.")
    return 0


def do_apply(root, accepted_md5s=()):
    rc = do_check(root, accepted_md5s)
    if rc != 0:
        return rc
    path = os.path.join(root, EDITED_FILE)
    text = open(path, encoding="utf8").read()
    if MARKER in text:
        return 0
    pre = md5(path)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path + ".bak-%s-%s" % (MARKER, stamp)
    shutil.copy2(path, backup)
    out = text
    for old, new in EDITS:
        out = out.replace(old, new, 1)
    tmp = os.path.join(os.path.dirname(path), ".tmp-" + MARKER + "-" + EDITED_FILE)
    open(tmp, "w", encoding="utf8").write(out)
    ok, why = lua_check(tmp)
    if not ok:
        os.remove(tmp)
        say("FAILED", "patched file does not parse:", why, "- nothing changed; backup", backup, "kept")
        return 4
    os.replace(tmp, path)
    shutil.copystat(backup, path)
    say("APPLIED", EDITED_FILE, pre, "->", md5(path), "(%s)" % why)
    say("BACKUP", backup)
    say("NOTE: mod_lua re-reads this file from disk on every dialplan invocation")
    say("(no cache-scripts in lua.conf.xml) - NO FreeSWITCH restart needed or performed.")
    return 0


def accept_md5_values():
    vals = []
    argv = sys.argv
    for i, a in enumerate(argv):
        if a == "--accept-md5" and i + 1 < len(argv):
            vals.append(argv[i + 1].strip().lower())
    return vals


def do_rollback(root, apply_it):
    path = os.path.join(root, EDITED_FILE)
    backups = sorted(glob.glob(path + ".bak-%s-*" % MARKER))
    if not os.path.isfile(path):
        say("REFUSED", EDITED_FILE, "does not exist")
        return 3
    text = open(path, encoding="utf8").read()
    if MARKER not in text:
        if md5(path) == EXPECTED_PRE:
            say("OK", "already rolled back:", EDITED_FILE, "is", EXPECTED_PRE)
            return 0
        say("REFUSED", EDITED_FILE, "carries no", MARKER, "and is md5", md5(path), "- not ours to roll back")
        return 3
    if not backups:
        say("REFUSED", "no backup", path + ".bak-%s-*" % MARKER)
        return 3
    backup = backups[-1]
    trial = open(backup, encoding="utf8").read()
    for old, new in EDITS:
        trial = trial.replace(old, new, 1)
    expected_post = hashlib.md5(trial.encode("utf8")).hexdigest()
    now = md5(path)
    if now != expected_post and now not in accept_md5_values():
        say("REFUSED", EDITED_FILE, "is md5", now, "but this patch would have left", expected_post,
            "- edited by someone else since; pass --accept-md5", now, "to override")
        return 3
    if not apply_it:
        say("WOULD RESTORE", backup, "->", EDITED_FILE, "(md5 %s)" % md5(backup))
        say("REPORT ONLY. Re-run with --apply to restore.")
        return 0
    shutil.copy2(backup, path)
    say("ROLLED BACK", EDITED_FILE, "-> md5", md5(path))
    return 0


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--") and a not in accept_md5_values()]
    apply_it = "--apply" in sys.argv
    rollback = "--rollback" in sys.argv
    if not args:
        raise SystemExit("usage: patch_hold_no_agent.py <dir holding callcenter-queue.lua> [--apply] [--rollback] [--accept-md5 <md5>]...")
    root = args[0]
    if not os.path.isdir(root):
        raise SystemExit("REFUSED: %s is not a directory" % root)
    if rollback:
        return do_rollback(root, apply_it)
    if apply_it:
        return do_apply(root, accept_md5_values())
    return do_check(root, accept_md5_values())


if __name__ == "__main__":
    sys.exit(main())
