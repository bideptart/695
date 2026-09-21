# Final release audit — customer-account RC2 (21 September 2026)

Independent auditor. Builds nothing, changes no product code.

- Branch audited: `release/customer-account-rc2-20260921`, tip `27d52c92`
- Audit branch: `audit/final-release-rc2-20260921`, cut from that tip
- Hosts: 215 = this machine (source). 181 = `ssh mcm-api-new` (104.194.8.181),
  used STRICTLY read-only (cat/md5sum/stat/grep, SELECT/SHOW). Nothing was left on 181.
- Freshness cutoff: nothing in this document was rechecked after the timestamp on its row.
- DEPLOY IS NOT APPROVED. Nothing was installed, restarted, migrated or backfilled anywhere.

## States

OPEN = the problem remains · CLAIMED = a builder says it is fixed, nothing proven ·
CONFIRMED = this auditor retested it, with a control, and it held ·
HONEST = still does not work, but the screen says so truthfully · NOT RUN = not checked this session.
A row with a blank Evidence column is OPEN whatever the state column says.

## Summary table

| # | Claim | State | Host | Evidence |
|---|---|---|---|---|
| _(filled in as each check finishes)_ | | | | |

## Defects

_(filled in as each check finishes)_

## Verdict

_(written last)_
