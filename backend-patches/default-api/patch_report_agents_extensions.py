#!/usr/bin/env python3
"""Campaign summary "Agent call figures" showed 0 for everyone (F8, 9 Sep 2026).

The gateway's /api/tenant/report/agents threw away the `extensions` the caller
sent and reported only users whose role is AGENT; campaign members are usually
admins and supervisors, so the panel got no rows. This anchored patch of the
LIVE dist file (which carries other hand-applied changes, so it is never
replaced whole) honours explicit extensions and returns one row per extension
with the figures both flat and under `stats`.

    python3 patch_report_agents_extensions.py            # dry run
    python3 patch_report_agents_extensions.py --apply    # backup + write
"""
import hashlib, os, shutil, sys, time

FILE = os.environ.get("FILE", "/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js")

REPLACEMENTS = [
    (
        "honour explicit extensions",
        """            const agentsData = yield this.invitedAgentReportList(callListRequest, userData);
            const extensions = agentsData.rows.map((u) => { var _a; return u.extension || ((_a = u.dataValues) === null || _a === void 0 ? void 0 : _a.extension); }).filter(Boolean);
            callListRequest = Object.assign(Object.assign({}, callListRequest), { extensions: extensions });
""",
        """            /* A campaign summary sends the extensions of the campaign's members, who
               may be admins or supervisors; the AGENT-role list used to replace
               them and the panel showed 0 for everyone. */
            const explicitExtensions = Array.isArray(req.body && req.body.extensions)
                ? req.body.extensions.map((e) => String(e || "").trim()).filter(Boolean).slice(0, 200)
                : [];
            const agentsData = explicitExtensions.length
                ? { limit: explicitExtensions.length, currentPage: 1, totalItems: explicitExtensions.length, totalPages: 1, rows: [] }
                : yield this.invitedAgentReportList(callListRequest, userData);
            const extensions = explicitExtensions.length
                ? explicitExtensions
                : agentsData.rows.map((u) => { var _a; return u.extension || ((_a = u.dataValues) === null || _a === void 0 ? void 0 : _a.extension); }).filter(Boolean);
            callListRequest = Object.assign(Object.assign({}, callListRequest), { extensions: extensions });
""",
    ),
    (
        "one row per requested extension",
        """                const mergedRows = agents.map((agent) => {
                    const tenantRow = tenantRows.find((r) => String(r.extension) === String(agent.extension));
                    return Object.assign(Object.assign({}, agent), { stats: tenantRow || null });
                });
""",
        """                const mergedRows = explicitExtensions.length
                    ? tenantRows.map((r) => Object.assign(Object.assign({ extension: r.extension }, r), { stats: r }))
                    : agents.map((agent) => {
                        const tenantRow = tenantRows.find((r) => String(r.extension) === String(agent.extension));
                        return Object.assign(Object.assign({}, agent), { stats: tenantRow || null });
                    });
""",
    ),
]

def md5(p): return hashlib.md5(open(p, "rb").read()).hexdigest()

def main():
    apply_it = "--apply" in sys.argv
    src = open(FILE, encoding="utf-8").read(); out = src
    print("file :", FILE); print("md5  :", md5(FILE))
    ok = True
    for label, old, new in REPLACEMENTS:
        if new in out and old not in out:
            print("  [skip] %-34s already applied" % label); continue
        n = out.count(old)
        if n != 1:
            print("  [FAIL] %-34s anchor found %d times, expected 1" % (label, n)); ok = False; continue
        out = out.replace(old, new); print("  [ ok ] %-34s" % label)
    if not ok: sys.exit("ANCHORS DID NOT MATCH - nothing written.")
    print("size change: %+d bytes" % (len(out) - len(src)))
    if not apply_it: print("DRY RUN. Nothing written. Re-run with --apply."); return
    bak = "%s.bak-report-agents-%s" % (FILE, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(FILE, bak); open(FILE, "w", encoding="utf-8").write(out)
    print("backup:", bak); print("md5 now:", md5(FILE)); print("Now: pm2 restart default-api")

if __name__ == "__main__":
    main()
