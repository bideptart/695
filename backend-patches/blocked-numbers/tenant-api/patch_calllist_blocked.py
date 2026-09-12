#!/usr/bin/env python3
"""Call history knows a blocked call: not missed, its own filter, its own count.

Patches the LIVE tenant-api dist (dist/repositories/CallListRepository.js): the
source on the box and the repo have drifted from each other and the dist is a
superset of both, so the dist is the only honest target. The same edits are
made to the repo source for the record.

  * the derived `direction` column and the Missed filter read
        IF(status IN ('BLOCKED','SPAM'), 'Blocked', IF(billsec=0 AND direction='Inbound' AND is_voicemail=0, 'Missed', direction))
    so a stopped caller is shown as Blocked, never as Missed
  * direction filter "Blocked" -> status IN ('BLOCKED','SPAM')
  * call_stats: `missed` excludes blocked; new `blocked_calls` (the derived
    table the counts read from now carries `status`)

    python3 patch_calllist_blocked.py            # dry run
    python3 patch_calllist_blocked.py --apply    # backup + write; then pm2 reload tenant-api
"""
import hashlib, os, shutil, sys, time

FILE = os.environ.get("FILE", "/var/www/prod/tenant-api/dist/repositories/CallListRepository.js")
MARK = "status IN ('BLOCKED','SPAM')"

OLD_IF = "IF(billsec=0 AND direction='Inbound' AND is_voicemail=0, 'Missed', direction)"
NEW_IF = "IF(status IN ('BLOCKED','SPAM'), 'Blocked', IF(billsec=0 AND direction='Inbound' AND is_voicemail=0, 'Missed', direction))"
OLD_if = "if(billsec=0 AND direction='Inbound' AND is_voicemail=0, 'Missed', direction)"
NEW_if = "if(status IN ('BLOCKED','SPAM'), 'Blocked', if(billsec=0 AND direction='Inbound' AND is_voicemail=0, 'Missed', direction))"

OLD_VM = '''            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Voicemail") {
                where.is_voicemail = 1;
                where.direction = "Inbound";
            }
'''
NEW_VM = '''            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Blocked") {
                /* Directory > Blocked stopped these; the loader files them as BLOCKED / SPAM. */
                where = { [sequelize_1.Op.and]: [where, { status: { [sequelize_1.Op.in]: ["BLOCKED", "SPAM"] } }] };
            }
''' + OLD_VM

OLD_STATS = '''                SUM(CASE
                    WHEN direction = 'Inbound' AND is_voicemail = 0 AND billsec = 0
                    THEN 1 ELSE 0
                END) AS missed,
'''
NEW_STATS = '''                SUM(CASE
                    WHEN direction = 'Inbound' AND is_voicemail = 0 AND billsec = 0 AND status NOT IN ('BLOCKED','SPAM')
                    THEN 1 ELSE 0
                END) AS missed,
                SUM(CASE
                    WHEN status IN ('BLOCKED','SPAM')
                    THEN 1 ELSE 0
                END) AS blocked,
'''
OLD_DATA = "                missed_calls: parseInt(counts.missed),\n"
NEW_DATA = OLD_DATA + "                blocked_calls: parseInt(counts.blocked || 0),\n"


OLD_INNER = """            sipcall_id,
            direction,
            billsec,
            is_voicemail
            FROM call_history
"""
NEW_INNER = """            sipcall_id,
            direction,
            billsec,
            is_voicemail,
            status
            FROM call_history
"""

EXPECT = [(OLD_INNER, NEW_INNER, 1), (OLD_IF, NEW_IF, 3), (OLD_if, NEW_if, 5), (OLD_VM, NEW_VM, 2), (OLD_STATS, NEW_STATS, 2), (OLD_DATA, NEW_DATA, 1)]


def main():
    src = open(FILE).read()
    print(FILE, "md5", hashlib.md5(src.encode()).hexdigest())
    if MARK in src:
        print("already patched"); return
    for old, new, n in EXPECT:
        c = src.count(old)
        if c != n:
            raise SystemExit("anchor found %d times, expected %d: %r" % (c, n, old[:70]))
        src = src.replace(old, new)
    if "--apply" not in sys.argv:
        print("dry run ok; add --apply"); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-blocked-calls-%s" % (FILE, stamp)
    shutil.copy2(FILE, backup)
    open(FILE + ".tmp", "w").write(src)
    os.replace(FILE + ".tmp", FILE)
    print("patched (backup %s); now: pm2 reload tenant-api" % backup)


if __name__ == "__main__":
    main()
