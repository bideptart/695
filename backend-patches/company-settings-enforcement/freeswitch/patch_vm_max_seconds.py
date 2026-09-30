#!/usr/bin/env python3
"""save-voicemail.lua honours the company's maximum message length.

voicemail_save() in /etc/freeswitch/scripts/functions.lua recorded for a fixed
300 seconds. The dialplan now sends `vm_max_seconds` down the channel from
Company > Policies (see ../fs-xml-api/patch_company_greetings_and_policies.py);
this makes the script read it, keeping 300 when nothing is set and clamping
to 30..900 so a bad value cannot cut a message off or record for an hour.

/etc/freeswitch is a host directory mounted into the mcm-freeswitch container,
so the edit is live for the next voicemail; no restart needed (lua is read per
call).

    python3 patch_vm_max_seconds.py            # dry run
    python3 patch_vm_max_seconds.py --apply
"""
import hashlib, os, shutil, sys, time

FILE = os.environ.get("FILE", "/etc/freeswitch/scripts/functions.lua")
OLD = "        max_len_seconds = 300;\n"
NEW = '''        -- Company > Policies > maximum message length, sent by the dialplan as
        -- vm_max_seconds. 300 when the company has not set one; 30..900 always.
        max_len_seconds = tonumber(session:getVariable("vm_max_seconds")) or 300;
        if max_len_seconds < 30 then max_len_seconds = 30; end
        if max_len_seconds > 900 then max_len_seconds = 900; end
'''


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def main():
    apply_it = "--apply" in sys.argv
    src = open(FILE, encoding="utf-8").read()
    print("file :", FILE)
    print("md5  :", md5(FILE))
    if NEW in src:
        print("  [skip] already applied")
        return
    n = src.count(OLD)
    if n != 1:
        sys.exit("  [FAIL] anchor found %d times, expected 1 - nothing written." % n)
    out = src.replace(OLD, NEW)
    print("  [ ok ] vm_max_seconds read from the channel")
    print("size change: %+d bytes" % (len(out) - len(src)))
    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply.")
        return
    bak = "%s.bak-vm-max-%s" % (FILE, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(FILE, bak)
    open(FILE, "w", encoding="utf-8").write(out)
    print("backup:", bak)
    print("md5 now:", md5(FILE))


if __name__ == "__main__":
    main()
