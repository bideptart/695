#!/usr/bin/env python3
"""Finish the voicemail-email install: hook functions.lua, on the HOST path.

Written 21 Sep 2026 after apply-voicemail-email.sh's docker-exec step failed:
`OCI runtime exec failed ... python3 not found in $PATH` - the mcm-freeswitch
container has no python3. It never needed one: `docker inspect mcm-freeswitch`
shows /etc/freeswitch is a straight bind mount from the HOST's /etc/freeswitch,
confirmed by editing functions.lua at that host path directly. The host has
python3 at /usr/bin/python3. This script edits the host path and never calls
docker exec for anything but the (harmless, python3-free) restart check.

At the point this runs, dialplan_service.py has ALREADY been patched and is
sitting on disk with the new decision code unused, because fs-xml-api was never
restarted to pick it up. This script does the one remaining thing: hook
functions.lua, then restart fs-xml-api so the file already on disk finally
takes effect.

    ssh root@104.194.8.181 'python3 - <<PY' < apply-voicemail-email-lua-hook.py
or, from 215:
    ssh root@104.194.8.181 "$(cat apply-voicemail-email-lua-hook.py)"

Idempotent: if functions.lua already calls voicemail_email, this changes
nothing and exits 0.
"""
import io
import subprocess
import sys
import time

PATH = "/etc/freeswitch/scripts/functions.lua"

with io.open(PATH, encoding="utf-8") as handle:
    text = handle.read()

if "voicemail_email" in text:
    print("already hooked - functions.lua already calls voicemail_email")
    sys.exit(0)

OLD = '''        if(tonumber(message_length) >= 3) then
            session:setVariable("is_voicemail","Y");'''
NEW = '''        if(tonumber(message_length) >= 3) then
            session:setVariable("is_voicemail","Y");
            -- Never allowed to fail the call: the caller has already hung up.
            pcall(voicemail_email, session,
                  session:getVariable("vm_target_extension"),
                  session:getVariable("effective_caller_id_number"),
                  message_length, vm_msgfile);'''

count = text.count(OLD)
if count != 1:
    raise SystemExit("ABORT: insertion anchor matched %d times, need exactly 1 - nothing written" % count)

stamp = time.strftime("%Y%m%d-%H%M%S")
backup = "%s.bak-vmemail-hookfix-%s" % (PATH, stamp)
with io.open(backup, "w", encoding="utf-8") as handle:
    handle.write(text)

out = "require(\"voicemail-email\");\n" + text.replace(OLD, NEW, 1)
with io.open(PATH, "w", encoding="utf-8") as handle:
    handle.write(out)

print("patched %s. Backup: %s" % (PATH, backup))
print("Restarting fs-xml-api to load it, and the dialplan_service.py already on disk...")
# flush BEFORE the subprocess calls below: over ssh, stdout is fully buffered
# rather than line-buffered, but subprocess.run() writes to the inherited fd
# directly - so without this, "active" from systemctl is-active can print
# before this script's own "patched"/"Restarting" lines have left the buffer,
# making a correct run look reordered. Confirmed 22 Sep 2026: the actual
# install was fine, but the terminal transcript looked wrong.
sys.stdout.flush()
result = subprocess.run(["systemctl", "restart", "fs-xml-api"])
if result.returncode != 0:
    raise SystemExit("ABORT: systemctl restart fs-xml-api failed (exit %d)" % result.returncode)
time.sleep(3)
sys.stdout.flush()
subprocess.run(["systemctl", "is-active", "fs-xml-api"])
sys.stdout.flush()
print("Roll back: cp -p %s %s && systemctl restart fs-xml-api" % (backup, PATH))
