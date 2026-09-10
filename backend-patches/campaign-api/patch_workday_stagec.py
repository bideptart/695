#!/usr/bin/env python3
"""Stage C (roles) fixes for the live campaign-api bundle (source: branch
feat/workday-stageC, worktree /root/mcm-wt/campaign-api-stageC):

  1. constants/workdayPermissions: the SUPERVISOR system role reads the
     SUPERVISOR column (was the AGENT column, so a supervisor the company had
     switched on was refused here with "Your role does not allow this.").
  2. models/AgentStatusHistoryModel: by_user_uuid is required when
     source is "supervisor" (audit trail: a change made on somebody must say
     who made it). Rows written by the picker (pymongo) are not validated by
     mongoose and are unaffected.
  3. repositories/AgentDayRepository: the history reads are pinned to the
     company's domain. A uuid asked for by name was otherwise trusted, so a
     manager of company A naming a uuid from company B read B's day
     (tests/e2e-tenant-isolation.ts proves the fix; production rows all carry
     the queue's domain - checked read-only on 10 Sep, 0 rows without one).

Idempotent; matches the bundle's escaped module text (each module sits inside
an eval("...") string). Refuses to write when any anchor is missing or appears
more than once. Leaves a dated .bak beside the bundle and runs node --check.

    python3 patch_workday_stagec.py /var/www/prod/campaign-api/dist/src/index.js [--check]

Proved on a copy of the live bundle 128f63ef (10 Sep 08:29): see ledger N-44-C.
"""
import io
import subprocess
import sys
import time


def esc(t):
    return t.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


EDITS = [
    (
        "supervisor column",
        'if (key === "MANAGER" || key === "SUB-ADMIN")\n        return "SUPERVISOR";',
        'if (key === "MANAGER" || key === "SUB-ADMIN" || key === "SUPERVISOR")\n        return "SUPERVISOR";',
        'key === "SUPERVISOR"',
    ),
    (
        "history by_user_uuid required for supervisor",
        'by_user_uuid: { type: String, default: "" },',
        'by_user_uuid: { type: String, default: "", required: [function () { return String(this.source ?? "") === "supervisor"; }, "by_user_uuid is required when source is supervisor"] },',
        "by_user_uuid is required when source is supervisor",
    ),
    (
        "agent-day: company domain",
        'const queues = await QueueModel.find(queueFilter).select("_id domain").lean();',
        'const queues = await QueueModel.find(queueFilter).select("_id domain").lean();\n'
        '        const companyDomain = String(queues.find((q) => q?.domain)?.domain ?? "").trim() || String(userData?.domain ?? "").trim();',
        "const companyDomain = String(queues.find((q) => q?.domain)?.domain",
    ),
    (
        "agent-day: history pinned to the domain",
        "const who = { $or: [{ user_uuid: { $in: uuids } }, { agent: { $in: agentNames } }] };",
        "const who = { $or: [{ user_uuid: { $in: uuids } }, { agent: { $in: agentNames } }] };\n"
        "        if (companyDomain) who.domain = companyDomain;",
        "if (companyDomain) who.domain = companyDomain;",
    ),
]


def main(argv):
    args = [a for a in argv if not a.startswith("--")]
    check = "--check" in argv
    if not args:
        print(__doc__)
        return 2
    path = args[0]
    s = io.open(path, encoding="utf-8").read()
    todo = []
    for what, a, b, marker in EDITS:
        if esc(marker) in s:
            print(f"{what}: already applied")
            continue
        ea = esc(a)
        n = s.count(ea)
        if n != 1:
            print(f"{what}: anchor found {n} times, expected 1; nothing written")
            return 2
        todo.append((what, ea, esc(b)))
    if not todo:
        print("nothing to do")
        return 0
    if check:
        for what, _, _ in todo:
            print(f"{what}: would apply")
        return 0
    bak = f"{path}.bak-stagec-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    for what, ea, eb in todo:
        s = s.replace(ea, eb, 1)
        print(f"{what}: applied")
    io.open(path, "w", encoding="utf-8").write(s)
    r = subprocess.run(["node", "--check", path], capture_output=True, text=True)
    if r.returncode != 0:
        io.open(path, "w", encoding="utf-8").write(io.open(bak, encoding="utf-8").read())
        print("node --check failed; bundle restored from backup:\n" + r.stderr)
        return 3
    print(f"ok; backup at {bak}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
