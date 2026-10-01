#!/usr/bin/env python3
"""D14 - caller-ID rotation spreads evenly instead of at random.

Dist patch for the live campaign-api bundle. The engine already prefers the
pool number sharing the lead's area code (local presence, the good half). When
none matches it picked AT RANDOM, which at scale burns numbers unevenly and by
chance. This makes the fallback least-recently-used per campaign, so nine calls
across a pool of three use each number three times.

Idempotent: a second run says "already applied". Anchors are matched in the
bundle's escaped form and must appear exactly once.

    python3 patch_callerid_lru.py --check /var/www/prod/campaign-api/dist/src/index.js
    python3 patch_callerid_lru.py --apply /var/www/prod/campaign-api/dist/src/index.js
"""
import io, sys, time

MARK = "MCM_CALLERID_LRU"

ANCHOR = '''                const wanted = areaCodeOf(phone);
                callerId =
                    (wanted && callerIds.find((candidate) => areaCodeOf(candidate) === wanted)) ||
                        callerIds[Math.floor(Math.random() * callerIds.length)];
'''
REPLACEMENT = '''                const wanted = areaCodeOf(phone);
                /* MCM_CALLERID_LRU: the area-code match still wins. Otherwise the
                   number used longest ago goes next, so a pool is worn evenly and
                   a supervisor can read per-number usage off the summary. Kept in
                   memory per campaign: one engine process, and a restart merely
                   starts the rotation again from the first number. */
                const lruKey = String(state.campaignId || campaign._id);
                const lastUsed = DialerEngine.callerIdLastUsed.get(lruKey) || new Map();
                DialerEngine.callerIdLastUsed.set(lruKey, lastUsed);
                callerId =
                    (wanted && callerIds.find((candidate) => areaCodeOf(candidate) === wanted)) ||
                        callerIds.reduce((best, candidate) => {
                            const t = lastUsed.get(candidate) || 0;
                            return best === null || t < (lastUsed.get(best) || 0) ? candidate : best;
                        }, null);
                /* A counter, never the clock: several picks land in one
                   millisecond, a timestamp ties, and a tie always went to the
                   first number (audit 21 Sep: 7/1/1 instead of 3/3/3). */
                DialerEngine.callerIdTick = (DialerEngine.callerIdTick || 0) + 1;
                lastUsed.set(callerId, DialerEngine.callerIdTick);
'''

# The static map the block above reads; hung off the class next to dryRun.
STATIC_ANCHOR = '''    static async originate(state, lead) {
'''
STATIC_INSERT = '''    /* MCM_CALLERID_LRU: campaignId -> (callerId -> last used ms). */
    static callerIdLastUsed = new Map();
'''


def esc(text):
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def main(argv):
    if len(argv) != 3 or argv[1] not in ("--check", "--apply"):
        print(__doc__); return 2
    mode, path = argv[1], argv[2]
    s = io.open(path, encoding="utf-8").read()
    if MARK in s:
        print("already applied"); return 0
    for name, a in (("pick", esc(ANCHOR)), ("static", esc(STATIC_ANCHOR))):
        n = s.count(a)
        if n != 1:
            print(f"{name} anchor found {n} times, expected 1; not touching the file"); return 2
    out = s.replace(esc(ANCHOR), esc(REPLACEMENT)).replace(esc(STATIC_ANCHOR), esc(STATIC_INSERT) + esc(STATIC_ANCHOR))
    if mode == "--check":
        print("check ok: both anchors found once; nothing written"); return 0
    bak = f"{path}.bak-callerid-lru-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(out)
    print(f"applied; backup: {bak}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
