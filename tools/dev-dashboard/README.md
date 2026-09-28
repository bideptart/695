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
