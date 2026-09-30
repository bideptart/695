#!/usr/bin/env python3
"""Duty list: a person whose queue rows carry no `user_detail.name` was listed
with an empty name (126 live rows had none on 10 Sep 2026; Sushil, uuid
c56baf9d, was one). The row's first and last name, then its extension, fill in.
Same change as source commit on feat/workday-stageA (QueueRepository.dutySummary).
Idempotent; matches the bundle's escaped module text.
    python3 patch_duty_list_names.py /var/www/prod/campaign-api/dist/src/index.js
"""
import io, subprocess, sys, time

def esc(t):
    return t.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")

A = '''            name: String(detail?.name ?? "").trim(),
            duty,
            on_call: rows.some((r) => this.rowOnCall(r)),
'''
B = '''            /* A queue row does not always carry `name` (126 live rows had
               none on 10 Sep, so their people were listed nameless); the
               first and last name, then the extension, fill in. */
            name: String(detail?.name ?? "").trim()
                || `${String(detail?.first_name ?? "").trim()} ${String(detail?.last_name ?? "").trim()}`.trim()
                || String(detail?.extension ?? "").trim() || String(first?.name ?? "").split("@")[0],
            duty,
            on_call: rows.some((r) => this.rowOnCall(r)),
'''
MARK = "so their people were listed nameless"

def main(path):
    s = io.open(path, encoding="utf-8").read()
    if MARK in s:
        print("duty list names: already applied"); return 0
    ea = esc(A)
    if s.count(ea) != 1:
        print(f"duty list names: anchor found {s.count(ea)} times, expected 1; nothing written"); return 2
    bak = f"{path}.bak-dutynames-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(s.replace(ea, esc(B)))
    subprocess.run(["node", "--check", path], check=True)
    print(f"applied; backup: {bak}"); return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "/var/www/prod/campaign-api/dist/src/index.js"))
