#!/usr/bin/env python3
"""The compliance report dies on any browser that still says "Asia/Calcutta".

WHAT THE USER SEES
  Opening a campaign record shows a red toast:

    Failed to optimize pipeline :: caused by :: unrecognized time zone
    identifier: "Asia/Calcutta"  #compliance/report

  and the whole campaign board's call-history section is empty.

WHY
  The browser reports its zone with `Intl.DateTimeFormat().resolvedOptions()
  .timeZone`. On this machine's Chrome (ICU 78) that returns the LEGACY name
  `Asia/Calcutta`, not `Asia/Kolkata` - ICU still treats Calcutta as the primary
  identifier for India, so there is nothing the browser can be asked to do
  differently, and canonicalising through Intl on the server makes it WORSE:

      Intl.DateTimeFormat("en-US",{timeZone:"Asia/Kolkata"})
        .resolvedOptions().timeZone   ->  "Asia/Calcutta"

  That string is passed straight into a Mongo aggregation:

      const dayExpr = { $dateToString: { format: "%Y-%m-%d",
                                         date: "$time", timezone } };

  mongod is configured with `timeZoneInfo: /usr/share/zoneinfo`, and Ubuntu's
  tzdata package ships WITHOUT the backward-compatibility links - they live in
  the separate `tzdata-legacy` package, which is not installed. So
  /usr/share/zoneinfo/Asia/Calcutta does not exist and Mongo refuses the name.
  Measured on the live box: 101 of the 150 link names in tzdata.zi are missing
  as files, so 101 legacy zone names would each produce this same 500.

  The existing guard does not catch it, because it asks the wrong library:

      try { dayjs().tz?.(timezone); } catch { throw 422 }

  Node's ICU is perfectly happy with Asia/Calcutta. Only Mongo is not.

WHAT CHANGES
  One expression. The raw zone is looked up in a table of the 101 link names
  that Mongo cannot resolve and replaced with the canonical name it can. A zone
  that is already canonical, or one not in the table, passes through untouched -
  so nothing that works today can start failing.

  The table was generated FROM the live box, not typed out: every `L <canonical>
  <alias>` line in /usr/share/zoneinfo/tzdata.zi whose alias has no file of its
  own, with alias chains resolved and every target verified to exist. It is
  baked in rather than read at runtime so the request path does no file I/O and
  the fix does not depend on `require` resolving inside a webpack eval module.

THE OTHER FIX, AND WHY IT IS NOT THIS ONE
  `apt-get install tzdata-legacy` would put all 150 links on disk and cure this
  for every service at once. mongod reads the zone database ONCE at startup, so
  it needs a mongod restart - every API on the box goes down with it. That is an
  owner's call in a maintenance window, not something to slip into a bug fix.
  This patch needs only a campaign-api restart.

SCOPE
  campaign-api is the only service on the box that feeds a caller-supplied
  timezone into a Mongo date operator: `$dateToString` appears exactly once in
  its bundle, and the eleven other places that read `request.timezone` all hand
  it to moment-timezone, which carries the link names and is unaffected.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/var/www/prod/campaign-api/dist/src/index.js"

# The code lives inside a webpack `eval("...")` string, so newlines are the two
# characters \ n and every quote is escaped. Match the file's bytes, not the
# source it was built from.
ANCHOR = (
    'complianceReport(request, userData) {\\n'
    '        const timezone = String(request?.timezone || \\"UTC\\").trim() || \\"UTC\\";'
)

# alias>canonical, generated from /usr/share/zoneinfo/tzdata.zi on the live box.
ALIASES = (
    "Africa/Asmera>Africa/Asmara|America/Argentina/ComodRivadavia>America/Argentina/Catamarca|"
    "America/Buenos_Aires>America/Argentina/Buenos_Aires|America/Catamarca>America/Argentina/Catamarca|"
    "America/Cordoba>America/Argentina/Cordoba|America/Fort_Wayne>America/Indiana/Indianapolis|"
    "America/Godthab>America/Nuuk|America/Indianapolis>America/Indiana/Indianapolis|"
    "America/Jujuy>America/Argentina/Jujuy|America/Knox_IN>America/Indiana/Knox|"
    "America/Louisville>America/Kentucky/Louisville|America/Mendoza>America/Argentina/Mendoza|"
    "America/Rosario>America/Argentina/Cordoba|Antarctica/South_Pole>Antarctica/McMurdo|"
    "Asia/Ashkhabad>Asia/Ashgabat|Asia/Calcutta>Asia/Kolkata|Asia/Chungking>Asia/Shanghai|"
    "Asia/Dacca>Asia/Dhaka|Asia/Katmandu>Asia/Kathmandu|Asia/Macao>Asia/Macau|"
    "Asia/Rangoon>Asia/Yangon|Asia/Saigon>Asia/Ho_Chi_Minh|Asia/Thimbu>Asia/Thimphu|"
    "Asia/Ujung_Pandang>Asia/Makassar|Asia/Ulan_Bator>Asia/Ulaanbaatar|Atlantic/Faeroe>Atlantic/Faroe|"
    "Australia/ACT>Australia/Sydney|Australia/LHI>Australia/Lord_Howe|Australia/NSW>Australia/Sydney|"
    "Australia/North>Australia/Darwin|Australia/Queensland>Australia/Brisbane|"
    "Australia/South>Australia/Adelaide|Australia/Tasmania>Australia/Hobart|"
    "Australia/Victoria>Australia/Melbourne|Australia/West>Australia/Perth|"
    "Brazil/Acre>America/Rio_Branco|Brazil/DeNoronha>America/Noronha|Brazil/East>America/Sao_Paulo|"
    "Brazil/West>America/Manaus|Canada/Atlantic>America/Halifax|Canada/Central>America/Winnipeg|"
    "Canada/Eastern>America/Toronto|Canada/Mountain>America/Edmonton|"
    "Canada/Newfoundland>America/St_Johns|Canada/Pacific>America/Vancouver|"
    "Canada/Saskatchewan>America/Regina|Canada/Yukon>America/Whitehorse|"
    "Chile/Continental>America/Santiago|Chile/EasterIsland>Pacific/Easter|Cuba>America/Havana|"
    "Egypt>Africa/Cairo|Eire>Europe/Dublin|Europe/Kiev>Europe/Kyiv|Europe/Uzhgorod>Europe/Kyiv|"
    "Europe/Zaporozhye>Europe/Kyiv|GB>Europe/London|GB-Eire>Europe/London|GMT+0>Etc/GMT|"
    "GMT-0>Etc/GMT|GMT0>Etc/GMT|Greenwich>Etc/GMT|Hongkong>Asia/Hong_Kong|"
    "Iceland>Atlantic/Reykjavik|Iran>Asia/Tehran|Israel>Asia/Jerusalem|Jamaica>America/Jamaica|"
    "Japan>Asia/Tokyo|Kwajalein>Pacific/Kwajalein|Libya>Africa/Tripoli|"
    "Mexico/BajaNorte>America/Tijuana|Mexico/BajaSur>America/Mazatlan|"
    "Mexico/General>America/Mexico_City|NZ>Pacific/Auckland|NZ-CHAT>Pacific/Chatham|"
    "Navajo>America/Denver|PRC>Asia/Shanghai|Pacific/Enderbury>Pacific/Kanton|"
    "Pacific/Ponape>Pacific/Pohnpei|Pacific/Truk>Pacific/Chuuk|Poland>Europe/Warsaw|"
    "Portugal>Europe/Lisbon|ROC>Asia/Taipei|ROK>Asia/Seoul|Singapore>Asia/Singapore|"
    "Turkey>Europe/Istanbul|UCT>Etc/UTC|US/Alaska>America/Anchorage|US/Aleutian>America/Adak|"
    "US/Arizona>America/Phoenix|US/Central>America/Chicago|"
    "US/East-Indiana>America/Indiana/Indianapolis|US/Eastern>America/New_York|"
    "US/Hawaii>Pacific/Honolulu|US/Indiana-Starke>America/Indiana/Knox|US/Michigan>America/Detroit|"
    "US/Mountain>America/Denver|US/Pacific>America/Los_Angeles|US/Samoa>Pacific/Pago_Pago|"
    "Universal>Etc/UTC|W-SU>Europe/Moscow|Zulu>Etc/UTC"
)

MARKER = "__mcmMongoTzAliases"

REPLACEMENT = (
    'complianceReport(request, userData) {\\n'
    '        /* MCM_TZ_ALIAS: Mongo reads /usr/share/zoneinfo, and Ubuntu tzdata ships'
    ' no backward links, so a browser that says \\"Asia/Calcutta\\" takes the whole'
    ' report down. Map the 101 link names Mongo cannot resolve onto the canonical'
    ' name it can; anything else passes through unchanged. */\\n'
    '        const timezone = (() => { const raw = String(request?.timezone || \\"UTC\\").trim() || \\"UTC\\";'
    ' const g = globalThis;'
    ' if (!g.' + MARKER + ') { g.' + MARKER + ' = Object.fromEntries('
    '\\"' + ALIASES + '\\".split(\\"|\\").map((p) => p.split(\\">\\"))); }'
    ' return g.' + MARKER + '[raw] || raw; })();'
)


def main():
    apply = "--apply" in sys.argv
    with open(TARGET) as fh:
        text = fh.read()

    print("target : %s" % TARGET)
    print("md5 now: %s" % hashlib.md5(text.encode()).hexdigest())
    print("bytes  : %d" % len(text))

    if MARKER in text:
        print("ALREADY APPLIED: the alias map is present.")
        return 0

    n = text.count(ANCHOR)
    if n != 1:
        print("REFUSING: expected exactly 1 anchor, found %d" % n)
        return 1

    patched = text.replace(ANCHOR, REPLACEMENT, 1)

    # The fault, restated as assertions.
    # guard, assignment, lookup
    if patched.count(MARKER) != 3:
        print("REFUSING: expected the marker exactly 3x, found %d" % patched.count(MARKER))
        return 1
    if patched.count("Asia/Calcutta>Asia/Kolkata") != 1:
        print("REFUSING: the alias the bug report names is not in the table exactly once")
        return 1
    if patched.count("$dateToString") != text.count("$dateToString"):
        print("REFUSING: the aggregation itself changed")
        return 1
    if patched.count("complianceReport") != text.count("complianceReport"):
        print("REFUSING: the method name count changed")
        return 1
    grew = len(patched) - len(text)
    if not (2000 < grew < 5000):
        print("REFUSING: unexpected size change of %d bytes" % grew)
        return 1

    print("patch adds %d bytes; md5 after: %s"
          % (grew, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then: pm2 restart campaign-api")
        return 0

    backup = "%s.bak-tzalias-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    with open(TARGET, "w") as fh:
        fh.write(patched)
    print("backed up to %s" % backup)
    print("installed. NOW: pm2 restart campaign-api")
    return 0


if __name__ == "__main__":
    sys.exit(main())
