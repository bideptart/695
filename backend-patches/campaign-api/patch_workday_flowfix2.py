#!/usr/bin/env python3
"""Workday flow fixes, part 2, for the live campaign-api bundle (source 30b4178
on fix/preview-blockers for the queue-save part; the sweeper part patches the
dist-only disconnect-grace code):
  1. queue save: a newcomer to a queue starts with the duty they hold on their
     other queues (newest row), not Available.
  2. sweeper: before signing anybody out, ask the presence record; a person
     whose session says web/mobile/desktop online has their stale disconnect
     stamp cleared instead (a page reload connects the new socket before the
     old one drops, and that stamp was never cleared).
Idempotent; matches the bundle's escaped module text.
    python3 patch_workday_flowfix2.py /var/www/prod/campaign-api/dist/src/index.js
"""
import io, sys, time

def esc(t):
    return t.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")

A1 = '''            const previousByName = new Map(previousAgentRows.map((row) => [String(row?.name || ""), row]));
'''
B1 = A1 + '''            /* A newcomer to this queue starts with the duty they hold elsewhere
               in the company (their newest row), so a queue save never puts an
               off-duty person back on duty or ends somebody's break. */
            const elsewhereRows = await QueueAgentModel.find({ queue_uuid: { $ne: queueDetail._id }, name: { $in: members.map((m) => `${m?.extension}@${domain}`) } }, { name: 1, status: 1, state: 1, break_reason: 1, last_status_change: 1 }).sort({ last_status_change: -1 }).lean();
            const elsewhereByName = new Map();
            for (const row of elsewhereRows) {
                const key = String(row?.name || "");
                if (!elsewhereByName.has(key))
                    elsewhereByName.set(key, row);
            }
'''
A2 = '''                            return { status: "Available", state: "Waiting" };
'''
B2 = '''                            const elsewhere = elsewhereByName.get(`${member?.extension}@${domain}`);
                            if (elsewhere && elsewhere.status) {
                                return {
                                    status: elsewhere.status,
                                    state: elsewhere.state || "Waiting",
                                    break_reason: elsewhere.break_reason ?? null,
                                    ...(elsewhere.last_status_change != null ? { last_status_change: elsewhere.last_status_change } : {}),
                                };
                            }
                            return { status: "Available", state: "Waiting" };
'''
A3 = '''        const changes = (0, QueueDutyPlan_1.planSweepBy)(rows, now, graceOf);
'''
B3 = '''        /* Presence is the truth about a live session. A disconnect stamp that
           a reconnect never cleared (a page reload connects the new socket
           before the old one drops) must not sign anybody out: the stamp is
           cleared and the person stays as they were. */
        const liveRows = await (async () => {
            try {
                const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
                const UserSession = mainDB.models.user_session;
                const uuids = [...new Set(rows.map((r) => String(r?.user_detail?.user_uuid || "")).filter(Boolean))];
                if (!UserSession || !uuids.length)
                    return rows;
                const sessions = await UserSession.find({ userUuid: { $in: uuids } }, { userUuid: 1, webOnline: 1, mobileOnline: 1, desktopOnline: 1 }).lean();
                const onlineNow = new Set(sessions.filter((s) => s?.webOnline === true || s?.mobileOnline === true || s?.desktopOnline === true).map((s) => String(s.userUuid)));
                const keep = [];
                for (const row of rows) {
                    if (onlineNow.has(String(row?.user_detail?.user_uuid || ""))) {
                        await queueAgentModel.updateOne({ _id: row._id }, { $set: { state: (0, QueueDutyPlan_1.restingState)((0, QueueDutyPlan_1.dutyOf)(row)), disconnected_at: 0 } });
                        console.warn(`[duty] disconnect stamp cleared for ${row?.name}: presence says the person is online`);
                    }
                    else
                        keep.push(row);
                }
                return keep;
            }
            catch (error) {
                console.error("[duty] presence re-check failed, sweeping as before:", error?.message || error);
                return rows;
            }
        })();
        const changes = (0, QueueDutyPlan_1.planSweepBy)(liveRows, now, graceOf);
'''
STEPS = (("queue-save newcomer duty", "elsewhereByName", A1, B1, A2, B2), ("sweeper presence re-check", "presence says the person is online", A3, B3, None, None))

def main(path):
    s = io.open(path, encoding="utf-8").read()
    pending = []
    for what, mark, a, b, a2, b2 in STEPS:
        if mark in s:
            print(f"{what}: already applied"); continue
        for anchor in (a, a2):
            if anchor and s.count(esc(anchor)) != 1:
                print(f"{what}: anchor found {s.count(esc(anchor))} times, expected 1; nothing written"); return 2
        pending.append((a, b, a2, b2))
    if not pending:
        return 0
    bak = f"{path}.bak-flowfix2-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    for a, b, a2, b2 in pending:
        s = s.replace(esc(a), esc(b))
        if a2:
            s = s.replace(esc(a2), esc(b2))
    io.open(path, "w", encoding="utf-8").write(s)
    print(f"applied; backup: {bak}"); return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
