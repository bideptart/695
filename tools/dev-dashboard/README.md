# Developer progress dashboard

Password-protected page on 215: https://unified.mycountrymobile.com/reports/dev-dashboard/ (login in /root/devdash-login.txt on 215).

- Page: `index.html` → /var/www/mcm-devdash/
- API: `server.js` + `collect.js` → /opt/mcm-devdash, pm2 `devdash-api` on 127.0.0.1:8973
- Data: /var/lib/mcm-devdash/state.json; repos to read in /var/lib/mcm-devdash/config.json (mirrors in ./mirrors)
- nginx: two `location ^~ /reports/dev-dashboard/...` blocks with `auth_basic` in the unified site
- Seed: `python3 build_seed.py audit-2026-09-26 2026-09-26` builds seed.json from the audit + items.py (used only when no state exists)

Commits are read every 30 minutes. A commit whose subject starts with a work-item ID (`S1: ...`, `[C3] ...`, `B5 N1: ...`)
or has a `Fix: S5, S6` line moves that item from OPEN to CLAIMED. `Agent: Codex|Claude|Cursor` (or Claude's Co-Authored-By) records the AI agent.

Auditor CLI on 215 (`devdash`): `devdash status S1 CONFIRMED --by "Auditor" --note "old token 401"`, `devdash add ...`,
`devdash import-audit <dir> <date>` after a re-audit, `devdash due S1 2026-10-02`, `devdash sync`, `devdash list OPEN`.

Date filter (Today, 2, 3, 7, 14 days, custom) applies to commits, daily work and developer figures. The Timeline tab forecasts finish dates from the pace of auditor-confirmed work (P0 = 3 points, P1 = 2, P2 = 1) over the last 7 days; it is a projection, not a commitment.

## Live checks (no AI)
- `livecheck.py` (215) runs outside-in probes (ports, no-login routes, admin allowlist, HSTS…) and calls the checker on 96 with
  `/root/.ssh/mcm_livecheck`. On 96 that key is forced to `command="/usr/local/sbin/mcm-livecheck"` (from 215 only, no pty/forwarding),
  so it can run nothing else. `livecheck/mcm-livecheck` is the read-only checker; `--baseline` (root, interactive) records secret hashes
  in /etc/mcm-livecheck/baseline.json so rotation shows as a pass.
- devdash-api runs it every 3 hours and on the "Run live checks now" button (once per 2 min). Results only add a badge
  (passed / failing / regressed); they never change an item's status. CONFIRMED stays with the auditor.

## Deep audit (Claude)
Not enabled. An unattended AI run with access to the live server was refused by the session's safety policy and needs the owner's
explicit decision. Until then the deep audit runs on request in a Claude session and is loaded with `devdash import-audit`.

## Complete module inventory (28 Sep)
`inventory/` holds the six inventory results (k1–k4 API route groups, k5 screens, k6 competitor comparison), the brief, and
`merge.py`, which merges them with the 26 Sep audit into `audit-2026-09-28/` (29 modules, 448 features, 224 API/screen groups).
Missing P0 features count double and P1 once in a module's Built %; P2 features are listed but not counted. New modules
(qm, devapi, partner, support) are grouped as "not built yet" and kept out of the averages.

## Architecture tab
Shows the AWS production design (docs/AWS-PRODUCTION-1000-CALLS-2026-09-30.*) and the complete-application diagrams.
Files are copied to /var/www/mcm-devdash/architecture/ (same password as the dashboard).
