# Final independent security audit — customer-account programme, 21 September 2026

Auditor: independent (builds nothing, changes no product code).
Branch: `audit/final-security-20260921`, cut from `origin/security/hangup-tenant-proof-20260921` @f11cd0be.

## Freshness

Cutoff: **2026-09-21T17:47Z**. Nothing in this document was rechecked after that
time. Rows marked NOT RUN were not reached; they are not "passing".

## Hosts

| Short | Meaning |
|---|---|
| 215 | `134.119.214.215`, this machine, the source checkout |
| 181 | `104.194.8.181` via `ssh mcm-api-new`, live API + switch + DBs. **Read-only.** |

Another session patched 181 today (dialplan_service.py, socket-api, esl-manager
at ~14:02–14:03 UTC; default-api restarted 11:16:53). Every hash below was taken
fresh in this session; pids are never used as evidence.

## Scope

- A. `security/hangup-tenant-proof-20260921` @f11cd0be (contains
  `security/reaudit-fixes-20260921` @f9cb6304 and
  `security/esl-monitor-reconcile-20260921` @74be35c9).
- B. `security/voicemail-access-20260921` @6c6567c4.

## Verdict table

| # | Claim | Verdict | Evidence | Host |
|---|---|---|---|---|
| 1 | Cross-company hang-up finding (unpatched bytes) | pending | | |
| 2 | e14/e15 fix withstands attack | pending | | |
| 3 | Monitoring reach (e09/e10) | pending | | |
| 4 | N-1 scope provenance (e11/e12) | pending | | |
| 5 | AI recap guard (N-4) | pending | | |
| 6 | Call-report routes (e13) | pending | | |
| 7 | `db_name` on `req.auth` | pending | | |
| 8 | Voicemail access (B) | pending | | |
| 9 | Two unauthenticated write routes | pending | | |
| 10 | Patcher lifecycles | pending | | |
| 11 | Heavy gates (`test:core`, `tsc -b --force`) | pending | | |

## Findings

_(filled as each check completes)_

## New defects

_(filled as found)_

## Post-deploy live procedure

_(written at the end)_
