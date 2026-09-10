#!/usr/bin/env python3
"""Disconnect sweeper: a person whose session still has a live socket
(user_sessions.online true / socketId non-empty) is not signed out, even when
the presence service reports webOnline false.

Why (10 Sep 2026, ledger N-43 / N-44-A). The "23 rows carry the same stamp"
oddity is not a copy: one presence signal (callcampaign.queue.agent.status
webOnline=false) makes QueueRepository.queueAgentStatus stamp EVERY on-duty
row of the person with the same `now`, one updateOne per row (live: Umar's
18 rows, disconnected_at 1789030599, updated_at 08:56:40.595 .. 08:56:42.175Z).
At that moment his user_sessions row read online:true, webOnline:false,
mobileOnline:false, desktopOnline:false - a socket was still connected but
not classed as a browser - and 58 s later webOnline was true again. The
sweeper's presence re-check (flowfix2) trusts the three device flags only, so
with the 60 s grace such a person is signed out while their tab is open. This
patch counts `online` (and a non-empty socketId list) as present too; the
stamp is cleared and the person stays as they were. Nothing else changes: a
person with no socket at all is still signed out after the grace window.

Idempotent; matches the bundle's escaped module text; leaves a dated backup.
    python3 patch_sweeper_online_recheck.py /var/www/prod/campaign-api/dist/src/index.js
"""
import io, subprocess, sys, time

def esc(t):
    return t.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")

A = '''                const sessions = await UserSession.find({ userUuid: { $in: uuids } }, { userUuid: 1, webOnline: 1, mobileOnline: 1, desktopOnline: 1 }).lean();
                const onlineNow = new Set(sessions.filter((s) => s?.webOnline === true || s?.mobileOnline === true || s?.desktopOnline === true).map((s) => String(s.userUuid)));
'''
B = '''                const sessions = await UserSession.find({ userUuid: { $in: uuids } }, { userUuid: 1, webOnline: 1, mobileOnline: 1, desktopOnline: 1, online: 1, socketId: 1 }).lean();
                /* A live socket of any kind means the person's client is there.
                   The presence service has reported webOnline false while
                   `online` was true and a socket remained (10 Sep 08:56:39Z),
                   and the three device flags alone would then sign the person
                   out with their tab open. */
                const present = (s) => s?.webOnline === true || s?.mobileOnline === true || s?.desktopOnline === true
                    || s?.online === true || (Array.isArray(s?.socketId) && s.socketId.length > 0);
                const onlineNow = new Set(sessions.filter(present).map((s) => String(s.userUuid)));
'''
MARK = "A live socket of any kind means the person's client is there."

def main(path):
    s = io.open(path, encoding="utf-8").read()
    if MARK in s:
        print("sweeper online re-check: already applied"); return 0
    ea = esc(A)
    if s.count(ea) != 1:
        print(f"sweeper online re-check: anchor found {s.count(ea)} times, expected 1; nothing written"); return 2
    bak = f"{path}.bak-sweeper-online-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(s.replace(ea, esc(B)))
    subprocess.run(["node", "--check", path], check=True)
    print(f"applied; backup: {bak}"); return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "/var/www/prod/campaign-api/dist/src/index.js"))
