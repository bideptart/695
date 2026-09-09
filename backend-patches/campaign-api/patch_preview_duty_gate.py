#!/usr/bin/env python3
"""Preview leads: a person on break or off duty is handed no leads.

Dist patch for the live campaign-api bundle (source: fix/preview-blockers
254e0f9, CampaignRepository.isAgentEligibleForRealtimeReservations). The
reservation path judged eligibility on presence alone; this adds the duty
gate the queues already apply. Idempotent: run it twice and the second run
says "already applied".

    python3 patch_preview_duty_gate.py /var/www/prod/campaign-api/dist/src/index.js
"""
import io, sys, time

MARK = "ON_DUTY_AGENT_STATUSES"
ANCHOR = '''        const normalizedStatus = String(userSession?.status || "").toLowerCase();
        if (!this.ACTIVE_RESERVATION_AGENT_STATUSES.has(normalizedStatus)) {
            return false;
        }
'''
GATE = '''        /* Duty gates the campaign as well as the queues. A person on break or
           off duty (their queue-agent rows are 'On Break' / 'Logged Out') is
           handed no leads, whatever their presence says; the header chip is
           what tells them why. Somebody with no queue rows at all is judged on
           presence alone, as before. */
        const ON_DUTY_AGENT_STATUSES = new Set(["available", "available (on demand)", "available on demand", "on queue call", "in a queue call", "on call"]);
        const AgentModel = mainDB.models.Agent;
        if (AgentModel) {
            const rows = await AgentModel.find({ "user_detail.user_uuid": String(user_uuid) }, { status: 1 }).lean();
            if (rows.length && !rows.some((r) => ON_DUTY_AGENT_STATUSES.has(String(r?.status || "").toLowerCase()))) {
                return false;
            }
        }
'''

def esc(text):
    """The bundle keeps each module as an eval'd string literal, so the code is
    matched and inserted in its escaped form (backslashes, quotes, newlines)."""
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def main(path):
    s = io.open(path, encoding="utf-8").read()
    if MARK in s:
        print("already applied"); return 0
    anchor, gate = esc(ANCHOR), esc(GATE)
    if s.count(anchor) != 1:
        print(f"anchor found {s.count(anchor)} times, expected 1; not touching the file"); return 2
    bak = f"{path}.bak-preview-duty-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(s.replace(anchor, anchor + gate))
    print(f"applied; backup: {bak}"); return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
