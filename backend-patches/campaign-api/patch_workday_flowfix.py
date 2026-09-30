#!/usr/bin/env python3
"""Two small workday fixes for the live campaign-api bundle (source ea44f74 on
fix/preview-blockers):
  1. duty list/broadcast: when a person's queue rows disagree, the row changed
     most recently is the person's duty (was: any row on duty = on duty).
  2. agent-day rows: the person's name comes from first_name/last_name when the
     queue row has no `name`.
Idempotent; matches the bundle's escaped module text.
    python3 patch_workday_flowfix.py /var/www/prod/campaign-api/dist/src/index.js
"""
import io, sys, time

def esc(t):
    return t.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")

A1 = '''        const duties = rows.map((r) => this.dutyOfRow(r));
        const duty = duties.includes("on_duty") ? "on_duty" : duties.includes("on_break") ? "on_break" : "off_duty";
'''
B1 = '''        const duties = rows.map((r) => this.dutyOfRow(r));
        /* One change writes every row, so the rows should agree. When they do
           not (a per-row writer or a sweeper touched only some of them), the
           row changed most recently is the person's latest decision and is
           what the chip must show; "any row on duty" once showed a person as
           on duty for half an hour after the sweeper had signed them out. */
        const distinct = new Set(duties);
        let duty;
        if (distinct.size <= 1) {
            duty = duties[0] ?? "off_duty";
        }
        else {
            const newest = rows.reduce((top, r) => (Number(r?.last_status_change) || 0) > (Number(top?.last_status_change) || 0) ? r : top, rows[0]);
            duty = this.dutyOfRow(newest);
            console.warn(`[duty] rows disagree for ${userUuid}: ${JSON.stringify(Object.fromEntries([...distinct].map((d) => [d, duties.filter((x) => x === d).length])))}; showing the newest (${duty})`);
        }
'''
A2 = '''                name: String(detail?.name ?? "").trim() || String(detail?.extension ?? "").trim() || uuid,
'''
B2 = '''                name: String(detail?.name ?? "").trim()
                    || `${String(detail?.first_name ?? "").trim()} ${String(detail?.last_name ?? "").trim()}`.trim()
                    || String(detail?.extension ?? "").trim() || uuid,
'''
MARK1 = "[duty] rows disagree for"
MARK2 = "detail?.first_name"

def main(path):
    s = io.open(path, encoding="utf-8").read()
    todo = []
    for mark, a, b, what in ((MARK1, A1, B1, "duty newest-row"), (MARK2, A2, B2, "agent-day names")):
        if mark in s:
            print(f"{what}: already applied"); continue
        ea = esc(a)
        if s.count(ea) != 1:
            print(f"{what}: anchor found {s.count(ea)} times, expected 1; nothing written"); return 2
        todo.append((ea, esc(b)))
    if not todo:
        return 0
    bak = f"{path}.bak-flowfix-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    for ea, eb in todo:
        s = s.replace(ea, ea.replace(ea, eb))
    io.open(path, "w", encoding="utf-8").write(s)
    print(f"applied; backup: {bak}"); return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
